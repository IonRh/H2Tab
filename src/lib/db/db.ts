/**
 * 本地数据库（IndexedDB via Dexie）
 *
 * 用 IndexedDB 而非 chrome.storage 的原因：
 *   chrome.storage.local 单次读写要序列化整个对象，几千条书签会明显卡顿；
 *   Dexie 支持索引与分页查询，新标签页每次都全量读，性能差异很大。
 */

import Dexie, { type Table, type Transaction } from 'dexie'
import { notifyLocalSyncChange } from '../sync/localChanges'
import { nextPosition } from '../ordering'
import type { Bookmark, Tag, TabGroup, TabGroupItem, Wallpaper, SyncWidget, WidgetState } from '../types'

export class H2TabDB extends Dexie {
  bookmarks!: Table<Bookmark, string>
  tags!: Table<Tag, string>
  tabGroups!: Table<TabGroup, string>
  tabGroupItems!: Table<TabGroupItem, string>
  /** 本地壁纸。随同步推送到远端（见 sync/engine.ts 的 syncWallpaper） */
  wallpapers!: Table<Wallpaper, string>
  /** 小组件实例。参与同步：便签正文、待办这些都是用户内容 */
  widgets!: Table<SyncWidget, string>
  migrations!: Table<{ id: string }, string>

  constructor(name = 'H2Tab') {
    super(name)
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

    this.version(5).stores({ widgets: 'id, type, updatedAt' })
    this.version(6).stores({ migrations: 'id' })
  }
}

export const db = new H2TabDB()

const DATABASE_RENAME = 'database-rename'
const LEGACY_DATABASE = 'tabmark'

db.on('ready', async () => {
  if (await db.migrations.get(DATABASE_RENAME)) return
  if (!await Dexie.exists(LEGACY_DATABASE)) return

  const legacy = new H2TabDB(LEGACY_DATABASE)
  try {
    const tables = legacy.tables
    const contents = await legacy.transaction('r', tables, () =>
      Promise.all(tables.map(async (table) => ({ name: table.name, rows: await table.toArray() })))
    )
    await db.transaction('rw', db.tables, async (tx) => {
      if (await db.migrations.get(DATABASE_RENAME)) return
      trackedTransactions.add(tx.idbtrans)
      for (const { name, rows } of contents) {
        await tx.table(name).bulkPut(rows)
      }
      await db.migrations.add({ id: DATABASE_RENAME })
    })
  } finally {
    legacy.close()
  }
})

// 同一原生事务只通知一次，事务回滚时不会触发同步。
const trackedTransactions = new WeakSet<IDBTransaction>()
function notifyAfterCommit(tx: Transaction) {
  const transaction = tx.idbtrans
  if (trackedTransactions.has(transaction)) return
  trackedTransactions.add(transaction)
  transaction.addEventListener('complete', notifyLocalSyncChange, { once: true })
}

for (const table of [db.bookmarks, db.tags, db.tabGroups, db.tabGroupItems, db.widgets] as Table[]) {
  table.hook('creating', (_id, _item, tx) => notifyAfterCommit(tx))
  table.hook('updating', (changes, _id, _item, tx) => {
    if (Object.keys(changes).length) notifyAfterCommit(tx)
  })
  table.hook('deleting', (_id, _item, tx) => notifyAfterCommit(tx))
}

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
    async (tx) => {
    // 远端合并写回属于本次同步。
    trackedTransactions.add(tx.idbtrans)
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

/** 旧版组件从配置补回。已有记录和删除标记以数据库为准。 */
export async function migrateWidgets(legacy: WidgetState[], useDefaultClock: boolean): Promise<void> {
  const id = 'grid-widgets'
  if (await db.migrations.get(id)) return
  await db.transaction('rw', db.widgets, db.migrations, async (tx) => {
    trackedTransactions.add(tx.idbtrans)
    if (await db.migrations.get(id)) return
    const rows = await db.widgets.toArray()
    const existing = new Set(rows.map((widget) => widget.id))
    if (!useDefaultClock || rows.length === 0) {
      for (const widget of legacy) {
        if (!widget?.id || !widget.type || existing.has(widget.id)) continue
        await db.widgets.put({ ...widget, updatedAt: new Date(0).toISOString() })
        existing.add(widget.id)
      }
    }
    await db.migrations.add({ id })
  })
}

export async function loadWidgets(): Promise<WidgetState[]> {
  const rows = await db.widgets.toArray()
  return rows.filter((widget) => !widget.deletedAt)
    .map(({ updatedAt: _updatedAt, deletedAt: _deletedAt, ...widget }) => widget)
}

/** 单次操作只写它修改的组件。 */
export async function saveWidgetChanges(before: WidgetState[], after: WidgetState[]): Promise<void> {
  const previous = new Map(before.map((widget) => [widget.id, widget]))
  const next = new Set(after.map((widget) => widget.id))
  const edits = after.filter((widget) => JSON.stringify(previous.get(widget.id)) !== JSON.stringify(widget))
  const removals = before.filter((widget) => !next.has(widget.id))
  if (edits.length === 0 && removals.length === 0) return

  await db.transaction('rw', db.widgets, async () => {
    for (const widget of edits) {
      const current = await db.widgets.get(widget.id)
      if (current?.deletedAt) continue
      const updatedAt = new Date(Math.max(Date.now(), (Date.parse(current?.updatedAt ?? '') || 0) + 1)).toISOString()
      await db.widgets.put({ ...widget, updatedAt })
    }
    for (const widget of removals) {
      const current = await db.widgets.get(widget.id)
      if (!current || current.deletedAt) continue
      const updatedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString()
      await db.widgets.put({ ...current, updatedAt, deletedAt: updatedAt })
    }
  })
}
