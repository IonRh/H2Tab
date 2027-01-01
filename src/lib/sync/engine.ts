/**
 * 同步引擎
 *
 * 一次同步的完整流程：
 *   1. 从 WebDAV 拉远端快照
 *   2. 在写事务内读取本地全量数据
 *   3. 逐条合并（见 merge.ts）
 *   4. 在同一事务内写回本地库
 *   5. 把合并后的全量快照推回远端
 *   6. 另存一份按日期的历史快照，防止误同步丢数据
 *
 * 推回远端用"全量覆盖合并结果"而非增量补丁：
 * 数据量在几千条内是毫秒级，换来的是逻辑简单、不会因补丁丢失出现
 * 两端长期不一致。
 */

import { applyMergedData } from '../db/db'
import { mergeAll, purgeTombstones } from './merge'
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

function buildSnapshot(
  data: { bookmarks: unknown[]; tags: unknown[]; tabGroups: unknown[]; tabGroupItems: unknown[] },
  deviceId: string
): RemoteSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    deviceId,
    generatedAt: new Date().toISOString(),
    bookmarks: data.bookmarks as RemoteSnapshot['bookmarks'],
    tags: data.tags as RemoteSnapshot['tags'],
    tabGroups: data.tabGroups as RemoteSnapshot['tabGroups'],
    tabGroupItems: data.tabGroupItems as RemoteSnapshot['tabGroupItems'],
  }
}

/** 解析远端 JSON，格式异常时抛错而不是静默当成空数据 */
function parseRemote(raw: string | null): RemoteSnapshot | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as RemoteSnapshot
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('远端文件不是有效的 JSON 对象')
    }
    // 容忍缺字段（可能是别的版本写的），缺的当作空数组
    return {
      schemaVersion: parsed.schemaVersion ?? 0,
      deviceId: parsed.deviceId ?? 'unknown',
      generatedAt: parsed.generatedAt ?? new Date(0).toISOString(),
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      tabGroups: Array.isArray(parsed.tabGroups) ? parsed.tabGroups : [],
      tabGroupItems: Array.isArray(parsed.tabGroupItems) ? parsed.tabGroupItems : [],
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

    const snapshot = buildSnapshot(merged, deviceId)
    const json = JSON.stringify(snapshot, null, 2)

    await ensureDir(config)
    // 首次同步（远端没有文件）时先留一份空的，避免历史被覆盖
    if (options.writeHistory) {
      await backupHistory(config, json)
    }
    await putFile(config, SNAPSHOT_FILE, json)

    return {
      success: true,
      pushed: merged.pushCount,
      pulled: merged.pulledCount,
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
