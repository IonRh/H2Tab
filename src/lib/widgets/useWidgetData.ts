import { useEffect, useMemo, useState } from 'react'
import type { Bookmark, DeviceInfo, SyncConfig } from '../types'
import { getDeviceInfo, getSyncConfig } from '../settings'
import { relativeTime } from '../ui'

interface RecentItem {
  id: string
  title: string
  url: string
  favicon?: string
  when: string
}

interface TopItem {
  id: string
  title: string
  url: string
  favicon?: string
  count: number
}

export interface LibraryStats {
  total: number
  tags: number
  /** 一周内新增 */
  addedThisWeek: number
  /** 没有标签的条目数 */
  untagged: number
  /** 总点击量 */
  clicks: number
}

export interface SyncStatus {
  enabled: boolean
  serverUrl: string
  lastSyncAt?: string
  /** 「3 小时前」，没同步过就是空 */
  lastSyncText: string
  status?: DeviceInfo['lastSyncStatus']
  error?: string
}

interface Result {
  recent: RecentItem[]
  top: TopItem[]
  stats: LibraryStats
  sync: SyncStatus
  /** 同步配置变了要重读 */
  reloadSync: () => void
}

/**
 * 小组件要用的派生数据。
 *
 * 全部从已有的书签数据算出来，不额外存一份：
 * clickCount / lastClickedAt 本来就在维护，再存个「最近访问」表
 * 只会多一份要同步、可能对不上的数据。
 */
export function useWidgetData(bookmarks: Bookmark[]): Result {
  const [syncCfg, setSyncCfg] = useState<SyncConfig | null>(null)
  const [device, setDevice] = useState<DeviceInfo | null>(null)

  const loadSync = () => {
    Promise.all([getSyncConfig(), getDeviceInfo()]).then(([c, d]) => {
      setSyncCfg(c)
      setDevice(d)
    })
  }

  useEffect(() => {
    loadSync()

    // 同步完成后后台会更新 device.info，这里跟着刷新
    const supported = typeof chrome !== 'undefined' && chrome.storage?.onChanged
    if (!supported) return
    const onChange = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes['device.info'] || changes['config.sync']) loadSync()
    }
    chrome.storage.onChanged.addListener(onChange)
    return () => chrome.storage.onChanged.removeListener(onChange)
  }, [])

  const live = useMemo(() => bookmarks.filter((b) => !b.isArchived), [bookmarks])

  const recent = useMemo(
    () =>
      live
        .filter((b) => b.lastClickedAt)
        .sort((a, b) => (b.lastClickedAt ?? '').localeCompare(a.lastClickedAt ?? ''))
        .slice(0, 5)
        .map((b) => ({
          id: b.id,
          title: b.title,
          url: b.url,
          favicon: b.favicon,
          when: relativeTime(b.lastClickedAt),
        })),
    [live]
  )

  const top = useMemo(
    () =>
      live
        .filter((b) => b.clickCount > 0)
        .sort((a, b) => b.clickCount - a.clickCount)
        .slice(0, 5)
        .map((b) => ({
          id: b.id,
          title: b.title,
          url: b.url,
          favicon: b.favicon,
          count: b.clickCount,
        })),
    [live]
  )

  const stats = useMemo<LibraryStats>(() => {
    const weekAgo = Date.now() - 7 * 86400000
    const tags = new Set<string>()
    let addedThisWeek = 0
    let untagged = 0
    let clicks = 0

    for (const b of live) {
      for (const t of b.tags) tags.add(t)
      if (new Date(b.createdAt).getTime() >= weekAgo) addedThisWeek++
      if (b.tags.length === 0) untagged++
      clicks += b.clickCount
    }

    return { total: live.length, tags: tags.size, addedThisWeek, untagged, clicks }
  }, [live])

  const sync = useMemo<SyncStatus>(() => {
    return {
      enabled: syncCfg?.enabled ?? false,
      serverUrl: syncCfg?.serverUrl ?? '',
      lastSyncAt: device?.lastSyncAt,
      lastSyncText: device?.lastSyncAt ? relativeTime(device.lastSyncAt) : '',
      status: device?.lastSyncStatus,
      error: device?.lastSyncError,
    }
  }, [syncCfg, device])

  return { recent, top, stats, sync, reloadSync: loadSync }
}
