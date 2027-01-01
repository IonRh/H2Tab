/**
 * 书签库的读写封装
 *
 * 所有写操作都强制刷新 updatedAt——这是同步引擎判断"谁更新"的唯一依据，
 * 漏掉就意味这次修改不会同步到其它设备。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { db, loadLocalData, appendBookmark } from '../db/db'
import { sortByPosition, computeReposition } from '../ordering'
import type { Bookmark, Tag, TabGroup } from '../types'

export interface Library {
  bookmarks: Bookmark[]
  tags: Tag[]
  groups: TabGroup[]
  loading: boolean
  reload: () => Promise<void>
  addBookmark: (b: Bookmark) => Promise<void>
  updateBookmark: (id: string, patch: Partial<Bookmark>) => Promise<void>
  deleteBookmark: (id: string) => Promise<void>
  touchBookmark: (id: string) => Promise<void>
  /** 拖拽重排：把 activeId 移到 overId 的位置 */
  reorder: (activeId: string, overId: string) => Promise<void>
  /* ---- 文件夹 ---- */
  createFolder: (title: string) => Promise<TabGroup>
  renameFolder: (id: string, title: string) => Promise<void>
  deleteFolder: (id: string) => Promise<void>
  /** 把书签放进文件夹；groupId 传 undefined 表示移出 */
  moveToFolder: (bookmarkId: string, groupId?: string) => Promise<void>
}

export function useLibrary(): Library {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [groups, setGroups] = useState<TabGroup[]>([])
  const [loading, setLoading] = useState(true)
  /** 刷新序号：并发 reload 先发后到时，丢弃旧结果，避免界面闪回旧顺序 */
  const reloadSeq = useRef(0)

  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current
    try {
      const data = await loadLocalData()
      if (seq !== reloadSeq.current) return
      // 顺序完全由 position 决定——用户拖出来的顺序就是最终顺序。
      // 置顶不再影响网格排序，而是单独进底部 dock。
      setBookmarks(sortByPosition(data.bookmarks))
      setTags(data.tags)
      setGroups(data.tabGroups)
    } catch (e) {
      // 读库失败也要退出加载态，否则界面永远转圈
      console.error('[H2Tab] 读取本地数据失败', e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()

    // 后台同步完成后会广播，这里跟着刷新
    const onMessage = (msg: { type?: string }) => {
      if (msg?.type === 'DATA_CHANGED') reload()
    }
    // 非扩展环境（vite dev 预览）没有 runtime API
    const supported = typeof chrome !== 'undefined' && chrome.runtime?.onMessage
    if (supported) chrome.runtime.onMessage.addListener(onMessage)

    // 开发预览时从别处塞了数据，用这个事件触发刷新
    const onSeeded = () => reload()
    window.addEventListener('tabmark:seeded', onSeeded)

    return () => {
      if (supported) chrome.runtime.onMessage.removeListener(onMessage)
      window.removeEventListener('tabmark:seeded', onSeeded)
    }
  }, [reload])

  const addBookmark = useCallback(
    async (b: Bookmark) => {
      // position 在事务内按最新库数据计算，多个入口同时添加也不会撞号
      await appendBookmark(b)
      // 标签随书签自动落库，省得用户手动维护
      await syncTags(b.tags)
      await reload()
    },
    [reload]
  )

  const updateBookmark = useCallback(
    async (id: string, patch: Partial<Bookmark>) => {
      const existing = await db.bookmarks.get(id)
      if (!existing) return

      const next: Bookmark = {
        ...existing,
        ...patch,
        id,
        updatedAt: new Date().toISOString(),
      }
      await db.bookmarks.put(next)
      if (patch.tags) await syncTags(patch.tags)
      await reload()
    },
    [reload]
  )

  const deleteBookmark = useCallback(
    async (id: string) => {
      // 软删除：打墓碑，让其它设备同步时也删掉
      const existing = await db.bookmarks.get(id)
      if (!existing) return
      await db.bookmarks.put({
        ...existing,
        deletedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      await reload()
    },
    [reload]
  )

  /** 点开书签时累计点击次数，用于"常用"排序 */
  const touchBookmark = useCallback(
    async (id: string) => {
      const existing = await db.bookmarks.get(id)
      if (!existing) return
      const now = new Date().toISOString()
      await db.bookmarks.put({
        ...existing,
        clickCount: existing.clickCount + 1,
        lastClickedAt: now,
        // 点击数变化不算内容变更，但也得刷新时间才能同步
        updatedAt: now,
      })
    },
    []
  )

  /**
   * 拖拽重排。
   * 只更新被拖动那一项的 position（见 ordering.ts 里的说明），
   * 所以这里的写入量是 1 条，不会因为拖一次就让全量数据变"脏"。
   */
  const reorder = useCallback(
    async (activeId: string, overId: string) => {
      const { updates } = computeReposition(bookmarks, activeId, overId, false)
      if (updates.length === 0) return

      const now = new Date().toISOString()
      await db.transaction('rw', db.bookmarks, async () => {
        for (const u of updates) {
          const existing = await db.bookmarks.get(u.id)
          if (!existing) continue
          await db.bookmarks.put({ ...existing, position: u.position, updatedAt: now })
        }
      })

      // 先在内存里更新，避免等待整库重读导致视觉延迟
      setBookmarks((prev) => {
        const patched = prev.map((b) => {
          const u = updates.find((x) => x.id === b.id)
          return u ? { ...b, position: u.position } : b
        })
        return sortByPosition(patched)
      })
    },
    [bookmarks]
  )

  /* ---------------------------------------------------------- 文件夹 */

  const createFolder = useCallback(
    async (title: string): Promise<TabGroup> => {
      const now = new Date().toISOString()
      const group: TabGroup = {
        id: crypto.randomUUID(),
        title: title.trim() || '新建文件夹',
        createdAt: now,
        updatedAt: now,
      }
      await db.tabGroups.put(group)
      await reload()
      return group
    },
    [reload]
  )

  const renameFolder = useCallback(
    async (id: string, title: string) => {
      const existing = await db.tabGroups.get(id)
      if (!existing) return
      await db.tabGroups.put({
        ...existing,
        title: title.trim() || existing.title,
        updatedAt: new Date().toISOString(),
      })
      await reload()
    },
    [reload]
  )

  /**
   * 删文件夹。
   * 里面的书签不删，只是把 groupId 清掉放回顶层——
   * 删一个文件夹顺手删掉十几个书签，是很糟的意外。
   */
  const deleteFolder = useCallback(
    async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', db.tabGroups, db.bookmarks, async () => {
        const g = await db.tabGroups.get(id)
        if (g) await db.tabGroups.put({ ...g, deletedAt: now, updatedAt: now })

        const members = await db.bookmarks.where('groupId').equals(id).toArray()
        for (const b of members) {
          await db.bookmarks.put({ ...b, groupId: undefined, updatedAt: now })
        }
      })
      await reload()
    },
    [reload]
  )

  const moveToFolder = useCallback(
    async (bookmarkId: string, groupId?: string) => {
      const existing = await db.bookmarks.get(bookmarkId)
      if (!existing) return
      await db.bookmarks.put({
        ...existing,
        groupId,
        updatedAt: new Date().toISOString(),
      })
      await reload()
    },
    [reload]
  )

  return {
    bookmarks,
    tags,
    groups,
    loading,
    reload,
    addBookmark,
    updateBookmark,
    deleteBookmark,
    touchBookmark,
    reorder,
    createFolder,
    renameFolder,
    deleteFolder,
    moveToFolder,
  }
}

/** 把书签里出现的标签名补进标签表 */
async function syncTags(names: string[]) {
  const now = new Date().toISOString()
  for (const name of names) {
    const trimmed = name.trim()
    if (!trimmed) continue
    const existing = await db.tags.get(trimmed)
    if (!existing) {
      await db.tags.put({
        id: trimmed,
        name: trimmed,
        clickCount: 0,
        createdAt: now,
        updatedAt: now,
      })
    } else if (existing.deletedAt) {
      // 标签曾被删掉，现在又用上了，复活它
      await db.tags.put({ ...existing, deletedAt: undefined, updatedAt: now })
    }
  }
}
