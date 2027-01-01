/**
 * 本地数据库（IndexedDB via Dexie）
 *
 * 用 IndexedDB 而非 chrome.storage 的原因：
 *   chrome.storage.local 单次读写要序列化整个对象，几千条书签会明显卡顿；
 *   Dexie 支持索引与分页查询，新标签页每次都全量读，性能差异很大。
 */

import Dexie, { type Table } from 'dexie'
import { nextPosition } from '../ordering'
import type { Bookmark, Tag, TabGroup, TabGroupItem, Wallpaper, SyncWidget, WidgetState } from '../types'

export class TabMarkDB extends Dexie {
  bookmarks!: Table<Bookmark, string>
  tags!: Table<Tag, string>
  tabGroups!: Table<TabGroup, string>
  tabGroupItems!: Table<TabGroupItem, string>
  /** 本地壁纸。随同步推送到远端（见 sync/engine.ts 的 syncWallpaper） */
  wallpapers!: Table<Wallpaper, string>
  /** 小组件实例。参与同步：便签正文、待办这些都是用户内容 */
  widgets!: Table<SyncWidget, string>

  constructor() {
    super('tabmark')
    this.version(1).stores({
      // 索引字段：常用查询条件 + updatedAt（同步需要扫描增量）
      bookmarks: 'id, url, updatedAt, createdAt, deletedAt, isPinned, isArchived, *tags',
      tags: 'id, name, updatedAt, deletedAt',
      tabGroups: 'id, updatedAt, createdAt, deletedAt',
      tabGroupItems: 'id, groupId, updatedAt, position, deletedAt',
    })

    // v2：新增壁纸表
    this.version(2).stores({
      wallpapers: 'id, createdAt',
    })

    // v3：给书签加 position 索引，并把老数据按创建顺序补齐 position。
    // 必须在升级时一次性写好：若留着 undefined 让运行时回退到时间戳，
    // 新建书签（position=1000）会插到所有老书签前面，顺序就乱了。
    this.version(3)
      .stores({
        bookmarks: 'id, url, updatedAt, createdAt, deletedAt, isPinned, isArchived, position, *tags',
      })
      .upgrade(async (tx) => {
        const all = await tx.table('bookmarks').toArray()
        // 按创建时间升序，依次分配步长
        const ordered = [...all].sort(
          (a, b) => String(a.createdAt).localeCompare(String(b.createdAt))
        )
        const STEP = 1000
        await Promise.all(
          ordered.map((b, i) =>
            tx.table('bookmarks').update(b.id, { position: (i + 1) * STEP })
          )
        )
      })

    // v4：给 groupId 建索引。
    // 删文件夹时要找出成员书签，用的是 where('groupId').equals(id)——
    // 没有索引 Dexie 会直接抛 SchemaError，整个删除都做不成。
    this.version(4).stores({
      bookmarks:
        'id, url, updatedAt, createdAt, deletedAt, isPinned, isArchived, position, groupId, *tags',
    })

    /*
      v5：小组件实例独立成表。

      原来 widgets 存在 chrome.storage 的 config.grid 里。那样存有两个问题：
        1. 便签正文、待办清单、习惯打卡这些「用户内容」跟着布局一起躺在
           本机设置里，换台设备就没了——用户会当成数据丢失
        2. 整个数组共用一个存储键，没法逐条按 updatedAt 合并，
           两台设备各改一个组件时会互相覆盖

      提到 IndexedDB 后跟书签走同一套同步：逐条比较 updatedAt。
      布局（位置和尺寸）仍然留在 config.grid，因为那是本机偏好。
    */
    this.version(5)
      .stores({
        widgets: 'id, type, updatedAt',
      })
      .upgrade(async (tx) => {
        // 从 config.grid 把已有组件搬进来，避免升级后所有组件消失
        try {
          const res = await chrome.storage.local.get('config.grid')
          const grid = res['config.grid'] as
            | { widgets?: Array<Record<string, unknown>> }
            | undefined
          const list = grid?.widgets
          if (!Array.isArray(list)) return
          const now = new Date().toISOString()
          await Promise.all(
            list
              .filter((w) => w && typeof w.id === 'string')
              .map((w) =>
                tx.table('widgets').put({
                  id: w.id as string,
                  type: w.type,
                  tone: w.tone,
                  collapsed: w.collapsed,
                  data: w.data,
                  updatedAt: (w.updatedAt as string) ?? now,
                })
              )
          )
        } catch {
          // 读不到就留空，用户重新添加即可，不要卡住升级
        }
      })
  }
}

export const db = new TabMarkDB()

/** 取出全部未删除数据，供 UI 与同步使用 */
export async function loadLocalData(includeDeleted = false) {
  const [bookmarks, tags, tabGroups, tabGroupItems, widgets] = await Promise.all([
    db.bookmarks.toArray(),
    db.tags.toArray(),
    db.tabGroups.toArray(),
    db.tabGroupItems.toArray(),
    db.widgets.toArray(),
  ])

  if (includeDeleted) return { bookmarks, tags, tabGroups, tabGroupItems, widgets }

  const alive = <T extends { deletedAt?: string }>(arr: T[]) => arr.filter((x) => !x.deletedAt)
  return {
    bookmarks: alive(bookmarks),
    tags: alive(tags),
    tabGroups: alive(tabGroups),
    tabGroupItems: alive(tabGroupItems),
    widgets: alive(widgets),
  }
}

/**
 * 追加新书签到末尾。
 *
 * position 必须在写事务内按库中最新数据计算：popup、右键菜单、网格导入
 * 多个入口可能同时添加书签，先读后写会让两条记录拿到同一个 position，
 * 顺序只能靠 id 兜底，新加的图标就会和前一个来回换位置。
 * 传入的 position 一律忽略，由这里重算。
 */
export async function appendBookmark(b: Bookmark): Promise<Bookmark> {
  return db.transaction('rw', db.bookmarks, async () => {
    const alive = await db.bookmarks.filter((x) => !x.deletedAt).toArray()
    const next: Bookmark = { ...b, position: nextPosition(alive) }
    await db.bookmarks.put(next)
    return next
  })
}

/** 在同一个写事务内读取、合并并写回，不能传入网络请求前的旧快照。 */
export async function applyMergedData<T extends Awaited<ReturnType<typeof loadLocalData>>>(
  merge: (local: Awaited<ReturnType<typeof loadLocalData>>) => T
): Promise<T> {
  return db.transaction(
    'rw',
    db.bookmarks,
    db.tags,
    db.tabGroups,
    db.tabGroupItems,
    db.widgets,
    async () => {
    const data = merge(await loadLocalData(true))
    // 1. 先写入合并结果（bulkPut 是覆盖式写入，同 ID 以新值为准）
    await Promise.all([
      db.bookmarks.bulkPut(data.bookmarks),
      db.tags.bulkPut(data.tags),
      db.tabGroups.bulkPut(data.tabGroups),
      db.tabGroupItems.bulkPut(data.tabGroupItems),
      db.widgets.bulkPut(data.widgets),
    ])

    // 2. 再删掉本地有、但合并结果里已不存在的记录
    const keep = <T extends { id: string }>(arr: T[]) => new Set(arr.map((x) => x.id))
    const keepBookmarks = keep(data.bookmarks)
    const keepTags = keep(data.tags)
    const keepGroups = keep(data.tabGroups)
    const keepItems = keep(data.tabGroupItems)
    const keepWidgets = keep(data.widgets)

    await Promise.all([
      db.bookmarks
        .filter((x) => !keepBookmarks.has(x.id))
        .primaryKeys()
        .then((keys) => db.bookmarks.bulkDelete(keys)),
      db.tags
        .filter((x) => !keepTags.has(x.id))
        .primaryKeys()
        .then((keys) => db.tags.bulkDelete(keys)),
      db.tabGroups
        .filter((x) => !keepGroups.has(x.id))
        .primaryKeys()
        .then((keys) => db.tabGroups.bulkDelete(keys)),
      db.tabGroupItems
        .filter((x) => !keepItems.has(x.id))
        .primaryKeys()
        .then((keys) => db.tabGroupItems.bulkDelete(keys)),
      db.widgets
        .filter((x) => !keepWidgets.has(x.id))
        .primaryKeys()
        .then((keys) => db.widgets.bulkDelete(keys)),
    ])
      return data
    }
  )
}

/** 统计概览，新标签页顶部展示 */
export async function getStats() {
  const [total, pinned, archived] = await Promise.all([
    db.bookmarks.filter((b) => !b.deletedAt).count(),
    db.bookmarks.filter((b) => !b.deletedAt && b.isPinned).count(),
    db.bookmarks.filter((b) => !b.deletedAt && b.isArchived).count(),
  ])
  return { total, pinned, archived }
}

/* ---------------------------------------------------------------- 小组件 */

/**
 * 读取未删除的小组件实例，转成 UI 用的 WidgetState。
 *
 * 布局（位置、尺寸）不在库里，仍在 config.grid —— 那是本机偏好，
 * 换设备后屏幕尺寸不同，硬搬过去只会让格子错位。
 */
export async function loadWidgets(): Promise<WidgetState[]> {
  const rows = await db.widgets.toArray()
  return rows
    .filter((w) => !w.deletedAt)
    .map(({ updatedAt: _u, deletedAt: _d, ...rest }) => rest as WidgetState)
}

/** 新增或更新一个小组件（刷新 updatedAt，供同步比较） */
export async function putWidget(w: WidgetState): Promise<void> {
  const existing = await db.widgets.get(w.id)
  const row: SyncWidget = {
    ...existing,
    ...w,
    updatedAt: new Date().toISOString(),
  }
  await db.widgets.put(row)
}

/**
 * 软删除小组件。
 *
 * 用墓碑而不是物理删除：物理删除后同步时远端仍留着这条，
 * 下次同步会把组件「复活」回来。
 */
export async function removeWidgetRow(id: string): Promise<void> {
  const existing = await db.widgets.get(id)
  if (!existing) return
  await db.widgets.put({ ...existing, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
}
