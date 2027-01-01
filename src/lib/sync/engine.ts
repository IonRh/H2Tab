/**
 * 同步引擎
 *
 * 一次同步的完整流程：
 *   1. 从 WebDAV 拉远端快照
 *   2. 在写事务内读取本地全量数据
 *   3. 逐条合并（见 merge.ts / prefsMerge.ts）
 *   4. 在同一事务内写回本地库
 *   5. 把设置变更与布局合并进来
 *   6. 把合并后的全量快照推回远端
 *   7. 另存一份按日期的历史快照，防止误同步丢数据
 *
 * 推回远端用「全量覆盖合并结果」而非增量补丁：
 * 数据量在几千条内是毫秒级，换来的是逻辑简单、不会因补丁丢失出现
 * 两端长期不一致。
 *
 * v2 起同步范围扩大到设置与布局。壁纸图片体积大，单独走一个文件
 * （见 syncWallpaper），不塞进主快照把它撑到几 MB。
 */

import { applyMergedData, db } from '../db/db'
import { mergeAll, purgeTombstones } from './merge'
import { mergePrefs, mergeLayout, prefsToRemote } from './prefsMerge'
import { getPrefs, savePrefs, collapseAppearance, expandAppearance, type PrefMap } from './prefs'
import { getAppearance, getGrid, saveAppearance, saveGrid } from '../settings'
import { getFile, putFile, ensureDir, statFile } from '../webdav/client'
import type { SyncConfig, SyncResult, RemoteSnapshot } from '../types'
import { SCHEMA_VERSION } from '../types'

const SNAPSHOT_FILE = 'bookmarks.json'

/** 按日期备份，形如 history/2027-01-01.json */
function historyFilename(date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `history/${y}-${m}-${d}.json`
}

/** 壁纸图片单独存，避免主快照膨胀到几 MB */
function wallpaperFilename(id: string): string {
  return `wallpapers/${id}.jpg`
}

function buildSnapshot(
  data: Awaited<ReturnType<typeof mergeAll>>,
  deviceId: string,
  prefs: PrefMap,
  layout: RemoteSnapshot['layout']
): RemoteSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    deviceId,
    generatedAt: new Date().toISOString(),
    bookmarks: data.bookmarks,
    tags: data.tags,
    tabGroups: data.tabGroups,
    tabGroupItems: data.tabGroupItems,
    widgets: data.widgets,
    prefs: prefsToRemote(prefs),
    layout,
  }
}

/** 老版本快照没有 widgets / prefs / layout，缺的当空处理 */
function parseRemote(raw: string | null): RemoteSnapshot | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as RemoteSnapshot
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('远端文件不是有效的 JSON 对象')
    }
    // 容忍缺字段（可能是别的版本写的），缺的当作空
    return {
      schemaVersion: parsed.schemaVersion ?? 0,
      deviceId: parsed.deviceId ?? 'unknown',
      generatedAt: parsed.generatedAt ?? new Date(0).toISOString(),
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      tabGroups: Array.isArray(parsed.tabGroups) ? parsed.tabGroups : [],
      tabGroupItems: Array.isArray(parsed.tabGroupItems) ? parsed.tabGroupItems : [],
      widgets: Array.isArray(parsed.widgets) ? parsed.widgets : [],
      prefs: Array.isArray(parsed.prefs) ? parsed.prefs : [],
      layout: parsed.layout && typeof parsed.layout === 'object' ? parsed.layout : {},
    }
  } catch (e) {
    throw new Error(
      `远端数据解析失败，为避免覆盖已中止同步：${(e as Error).message}`
    )
  }
}

export interface SyncOptions {
  /** 由设置页「立即同步」触发时传 true，会额外写历史快照 */
  writeHistory?: boolean
}

/**
 * 执行一次完整同步。
 * 本地合并是原子操作；推送失败时已合并的本地数据仍会保留。
 */
export async function syncNow(
  config: SyncConfig,
  deviceId: string,
  options: SyncOptions = {}
): Promise<SyncResult> {
  const syncedAt = new Date().toISOString()

  if (!config.serverUrl || !config.username || !config.password) {
    return {
      success: false,
      pushed: 0,
      pulled: 0,
      conflicts: [],
      error: 'WebDAV 配置不完整，请先在设置页填写服务器地址、用户名和密码',
      syncedAt,
    }
  }

  try {
    // 网络请求必须在事务外完成，随后才读取最新本地数据。
    const remote = parseRemote(await getFile(config, SNAPSHOT_FILE))
    const merged = await applyMergedData((local) => {
      const result = mergeAll(local, remote)
      return { ...result, ...purgeTombstones(result) }
    })

    // ---------------------------------------------------------- 设置
    /*
      偏好按字段逐条合并：A 设备改主题、B 设备改模糊度，两边都能留下。

      首次同步（本机还没有任何时间戳记录）要区分两种情况：

        1. 远端也没有偏好 → 远端是空的，本机就是唯一真源，把本机设置
           记成当前时间推上去。不这么做的话本机时间戳是纪元值，
           以后任何设备的老数据都能盖掉它。

        2. 远端已有偏好 → 这是一台新设备在加入，本机那些「设置」其实
           只是 DEFAULT_APPEARANCE 的默认值，用户从没调过。
           这时必须以远端为准，否则新设备永远拉不到别处的配置。

      第 2 条是实测出来的：之前一律当成本机优先，结果新设备同步后
      主题还是默认的 auto，远端的深色设置根本拉不下来。
    */
    const currentAppearance = await getAppearance()
    const knownPrefs = await getPrefs()
    const hasLocalPrefs = Object.keys(knownPrefs).length > 0
    const remoteHasPrefs = (remote?.prefs?.length ?? 0) > 0

    const seeded = hasLocalPrefs || !remoteHasPrefs
      ? // 本机有记录，或远端什么都没有 → 沿用/记录本机设置
        expandAppearance(
          currentAppearance as unknown as Record<string, unknown>,
          knownPrefs,
          new Date().toISOString()
        )
      : // 新设备接入已有远端 → 不给本机设置任何「新」时间戳，
        // 全部用纪元时间，让远端的所有字段都赢
        expandAppearance(
          currentAppearance as unknown as Record<string, unknown>,
          knownPrefs,
          new Date(0).toISOString()
        )

    const prefResult = mergePrefs(seeded, remote?.prefs ?? [])
    await savePrefs(prefResult.merged)

    if (prefResult.dirty) {
      // 远端更新的字段写回本机设置对象，让 UI 立刻反映
      const patched = { ...currentAppearance, ...collapseAppearance(prefResult.merged) }
      await saveAppearance(patched as typeof currentAppearance)
    }

    // ---------------------------------------------------------- 布局
    // 只补本机没有的项，不覆盖本机已有顺序（屏幕尺寸因人而异）
    const localGrid = await getGrid()
    const layoutResult = mergeLayout(localGrid.layout, remote?.layout)
    if (layoutResult.pulledCount > 0) {
      await saveGrid({ ...localGrid, layout: layoutResult.merged })
    }

    // ---------------------------------------------------------- 壁纸
    const wallpaperPulled = await syncWallpaper(config, remote)

    // 推回远端的布局用合并结果：本机已有的 + 从远端补进来的
    const snapshot = buildSnapshot(merged, deviceId, prefResult.merged, layoutResult.merged)
    const json = JSON.stringify(snapshot, null, 2)

    await ensureDir(config)
    // 首次同步（远端没有文件）时先留一份空的，避免历史被覆盖
    if (options.writeHistory) {
      await backupHistory(config, json)
    }
    await putFile(config, SNAPSHOT_FILE, json)

    return {
      success: true,
      pushed: merged.pushCount + prefResult.toPush.length,
      pulled: merged.pulledCount + prefResult.pulledCount + layoutResult.pulledCount + wallpaperPulled,
      conflicts: merged.conflicts,
      syncedAt,
    }
  } catch (e) {
    return {
      success: false,
      pushed: 0,
      pulled: 0,
      conflicts: [],
      error: (e as Error).message,
      syncedAt,
    }
  }
}

/**
 * 同步本地壁纸图片。
 *
 * 外观设置里只有 `{ type: 'local', id }`，图片本体在 IndexedDB。
 * 另一台设备拿到这个 id 但本地没有对应图片，壁纸就是空的——
 * 所以图必须一起传。
 *
 * 存成单独文件而不是塞进 bookmarks.json：压缩后仍有 300-600KB，
 * 放进主快照会让每次同步的读写都变慢，而且主快照的每次 diff 都会
 * 因为这一大段 base64 变得不可读。
 *
 * 返回从远端拉取的壁纸数。
 */
async function syncWallpaper(
  config: SyncConfig,
  remote: RemoteSnapshot | null
): Promise<number> {
  try {
    const appearance = await getAppearance()
    const source = appearance.wallpaper

    // 本机用的是本地图片 → 推上去
    if (source.type === 'local') {
      const record = await db.wallpapers.get(source.id)
      if (!record) return 0
      const name = wallpaperFilename(source.id)
      const info = await statFile(config, name)
      // 同名已存在就不重传，壁纸 id 是 randomUUID，内容不会变
      if (!info.exists) {
        await ensureDir(config)
        await putFile(config, name, record.dataUrl)
      }
      return 0
    }

    // 本机没设壁纸，但远端有 → 拉下来
    const remoteWallpaper = await findRemoteWallpaper(remote)
    if (!remoteWallpaper) return 0

    const existing = await db.wallpapers.get(remoteWallpaper)
    if (existing) {
      // 图已在本地，只需要把设置指过去
      await saveAppearance({ ...appearance, wallpaper: { type: 'local', id: remoteWallpaper } })
      return 0
    }

    const dataUrl = await getFile(config, wallpaperFilename(remoteWallpaper))
    if (!dataUrl) return 0

    await db.wallpapers.put({
      id: remoteWallpaper,
      dataUrl,
      createdAt: new Date().toISOString(),
    })
    await saveAppearance({ ...appearance, wallpaper: { type: 'local', id: remoteWallpaper } })
    return 1
  } catch {
    // 壁纸同步失败不该阻断主同步——书签和设置比壁纸重要
    return 0
  }
}

/**
 * 从远端偏好里找出它引用的本地壁纸 id。
 * 远端存的 appearance.wallpaper 形如 { type: 'local', id: 'xxx' }。
 */
async function findRemoteWallpaper(remote: RemoteSnapshot | null): Promise<string | null> {
  const entry = remote?.prefs?.find((p) => p.key === 'appearance.wallpaper')
  const value = entry?.value as { type?: string; id?: string } | undefined
  if (value?.type === 'local' && typeof value.id === 'string' && value.id) return value.id
  return null
}

/**
 * 写历史备份。
 * 失败不影响主流程——备份是加分项，不该阻断同步。
 */
async function backupHistory(config: SyncConfig, content: string): Promise<void> {
  try {
    const name = historyFilename()
    const info = await statFile(config, name)
    // 同一天已经备份过就不覆盖，保留最早那份
    if (info.exists) return
    await putFile(config, name, content)
  } catch {
    // 静默失败
  }
}
