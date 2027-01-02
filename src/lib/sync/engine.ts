/** 合并本机与 WebDAV 上的数据，并保存同步快照。 */

import { applyMergedData, db } from '../db/db'
import { mergeAll, purgeTombstones } from './merge'
import { mergePrefs, mergeLayout, prefsToRemote } from './prefsMerge'
import { getPrefs, savePrefs, collapseAppearance, expandAppearance, type PrefMap } from './prefs'
import { applySyncedAppearance, DEFAULT_APPEARANCE, getAppearance, getGrid, migrateGridWidgets, applySyncedGrid } from '../settings'
import { getFile, putFile, readFile, statFile } from '../webdav/client'
import type { SyncConfig, SyncResult, RemoteSnapshot, AppearanceConfig, Wallpaper } from '../types'
import { SCHEMA_VERSION } from '../types'
import { isEncryptedBackup, openBackupEncryption, type BackupEncryption } from './encryption'

const SNAPSHOT_FILE = 'bookmarks.json'

/** 按日期备份，形如 history/2027-01-01.json */
function historyFilename(date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `history/${y}-${m}-${d}.json`
}

function buildSnapshot(
  data: Awaited<ReturnType<typeof mergeAll>>,
  deviceId: string,
  prefs: PrefMap,
  layout: RemoteSnapshot['layout'],
  image: Pick<RemoteSnapshot, 'wallpaper' | 'wallpaperFileId'>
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
    ...image,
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
      wallpaper: parsed.wallpaper,
      wallpaperFileId: parsed.wallpaperFileId,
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
    const remoteFile = await readFile(config, SNAPSHOT_FILE)
    const encrypted = remoteFile && isEncryptedBackup(remoteFile.content)
    const passphrase = config.encryptionPassphrase
    if (encrypted && !passphrase) {
      throw new Error('远端备份已加密，请填写同步加密口令')
    }
    if (passphrase && remoteFile && !encrypted) {
      throw new Error('当前目录已有明文备份，请使用新的远端目录保存加密备份')
    }
    const encryption = passphrase ? await openBackupEncryption(passphrase, remoteFile?.content) : undefined
    const remote = parseRemote(remoteFile
      ? encryption ? await encryption.unseal(remoteFile.content, 'snapshot') : remoteFile.content
      : null)
    const currentAppearance = await getAppearance()
    const knownPrefs = await getPrefs()
    const seeded = expandAppearance(currentAppearance as unknown as Record<string, unknown>, knownPrefs)
    // 升级前已修改的设置也要上传，首次安装的默认值可由远端恢复。
    const updatedAt = new Date().toISOString()
    for (const key of Object.keys(currentAppearance) as Array<keyof AppearanceConfig>) {
      const name = `appearance.${key}`
      const value = currentAppearance[key]
      if (!knownPrefs[name] && JSON.stringify(value) !== JSON.stringify(DEFAULT_APPEARANCE[key])) {
        seeded[name] = { key: name, value, updatedAt }
      }
    }
    const prefResult = mergePrefs(seeded, remote?.prefs ?? [])
    const appearance = { ...currentAppearance, ...collapseAppearance(prefResult.merged) }

    // 先确认图片可用，再应用引用。旧版独立文件仍可用于恢复。
    const { wallpaper, pulled: wallpaperPulled } = await resolveSyncWallpaper(config, appearance.wallpaper, remote, encryption)
    await migrateGridWidgets(!!remote?.widgets?.length)
    const merged = await applyMergedData((local) => {
      const result = mergeAll(local, remote)
      return { ...result, ...purgeTombstones(result) }
    })

    if (prefResult.dirty) await applySyncedAppearance(appearance)
    await savePrefs(prefResult.merged)

    const localGrid = await getGrid()
    const layoutResult = mergeLayout(localGrid.layout, remote?.layout)
    if (layoutResult.pulledCount > 0) {
      await applySyncedGrid({ ...localGrid, layout: layoutResult.merged })
    }

    const wallpaperFile = wallpaper && wallpaperFilename(wallpaper.id, encryption)
    let image: Pick<RemoteSnapshot, 'wallpaper' | 'wallpaperFileId'> = { wallpaper }
    if (wallpaper && wallpaperFile) {
      // 图片先于快照上传，网络中断时远端快照仍能正常恢复。
      if (remote?.wallpaperFileId !== wallpaper.id) {
        const content = encryption
          ? await encryption.seal(wallpaper.dataUrl, wallpaperFile)
          : wallpaper.dataUrl
        await putFile(config, wallpaperFile, content)
      }
      image = { wallpaperFileId: wallpaper.id }
    }

    const snapshot = buildSnapshot(merged, deviceId, prefResult.merged, layoutResult.merged, image)
    const json = JSON.stringify(snapshot)
    const changed = !remote || snapshotContent(snapshot) !== snapshotContent(remote)
    if (changed) {
      const conditions: Record<string, string> = {}
      if (!remoteFile) conditions['If-None-Match'] = '*'
      else if (remoteFile.etag?.startsWith('"')) conditions['If-Match'] = remoteFile.etag
      const content = encryption ? await encryption.seal(json, 'snapshot') : json
      await putFile(config, SNAPSHOT_FILE, content, conditions)
    }
    if (options.writeHistory) await backupHistory(config, json, encryption)

    return {
      success: true,
      pushed: changed ? merged.pushCount + prefResult.toPush.length : 0,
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

/** 忽略快照生成信息以及实体排列顺序，仅比较同步内容。 */
function snapshotContent(snapshot: RemoteSnapshot): string {
  const ordered = <T>(items: T[], key: (item: T) => string) =>
    [...items].sort((a, b) => key(a).localeCompare(key(b)))

  return JSON.stringify({
    schemaVersion: snapshot.schemaVersion,
    bookmarks: ordered(snapshot.bookmarks, (item) => item.id),
    tags: ordered(snapshot.tags, (item) => item.id),
    tabGroups: ordered(snapshot.tabGroups, (item) => item.id),
    tabGroupItems: ordered(snapshot.tabGroupItems, (item) => item.id),
    widgets: ordered(snapshot.widgets ?? [], (item) => item.id),
    prefs: ordered(snapshot.prefs ?? [], (item) => item.key),
    layout: ordered(Object.entries(snapshot.layout ?? {}), ([id]) => id),
    wallpaper: snapshot.wallpaper,
    wallpaperFileId: snapshot.wallpaperFileId,
  })
}

function wallpaperFilename(id: string, encryption?: BackupEncryption): string | undefined {
  if (!/^[a-z0-9_-]+$/i.test(id)) return
  return encryption ? `wallpapers/${id}.${encryption.assetNamespace}.enc` : `wallpapers/${id}.jpg`
}

async function resolveSyncWallpaper(
  config: SyncConfig,
  source: AppearanceConfig['wallpaper'],
  remote: RemoteSnapshot | null,
  encryption?: BackupEncryption
): Promise<{ wallpaper?: Wallpaper; pulled: number }> {
  if (source.type !== 'local') return { pulled: 0 }

  const existing = await db.wallpapers.get(source.id)
  if (existing) return { wallpaper: existing, pulled: 0 }

  const embedded = remote?.wallpaper
  const filename = wallpaperFilename(source.id, encryption)
  let dataUrl: string | null = null
  if (embedded?.id === source.id) {
    dataUrl = embedded.dataUrl
  } else if (filename) {
    const content = await getFile(config, filename)
    dataUrl = content && encryption ? await encryption.unseal(content, filename) : content
  }
  if (typeof dataUrl !== 'string' || !/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/]+=*$/i.test(dataUrl)) {
    throw new Error('找不到同步快照引用的壁纸图片，请在仍有该图片的设备上重新同步')
  }

  const wallpaper = { id: source.id, dataUrl, createdAt: embedded?.createdAt ?? new Date().toISOString() }
  await db.wallpapers.put(wallpaper)
  return { wallpaper, pulled: 1 }
}

/**
 * 写历史备份。
 * 失败不影响主流程——备份是加分项，不该阻断同步。
 */
async function backupHistory(config: SyncConfig, json: string, encryption?: BackupEncryption): Promise<void> {
  try {
    const name = historyFilename()
    const info = await statFile(config, name)
    // 同一天已经备份过就不覆盖，保留最早那份
    if (info.exists) return
    const content = encryption ? await encryption.seal(json, 'snapshot') : json
    await putFile(config, name, content, { 'If-None-Match': '*' })
  } catch {
    // 静默失败
  }
}
