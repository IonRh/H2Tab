/**
 * 本地库写入测试
 *
 * 重点验证「同步落地不会抹掉同步期间新增的数据」。
 * 这类 bug 是静默丢数据，单靠人工点不出来。
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { indexedDB, IDBKeyRange } from 'fake-indexeddb'
import type { Bookmark } from '../types'

// Dexie 在 Node 下需要一个 IndexedDB 实现
globalThis.indexedDB = indexedDB
globalThis.IDBKeyRange = IDBKeyRange

// 必须在设置完全局对象之后再导入 db
const { db, H2TabDB, applyMergedData, appendBookmark } = await import('./db')

function bm(id: string, title = `书签 ${id}`): Bookmark {
  return {
    id,
    url: `https://example.com/${id}`,
    title,
    tags: [],
    isPinned: false,
    isArchived: false,
    clickCount: 0,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  }
}

it('升级时从旧数据库迁移书签、壁纸、组件和迁移标记', async () => {
  const legacy = new H2TabDB('tabmark')
  try {
    const wallpaper = { id: 'legacy-image', dataUrl: 'data:image/png;base64,AA==', createdAt: bm('old').createdAt }
    const widget = { id: 'legacy-note', type: 'note' as const, data: { text: '旧便签' }, updatedAt: bm('old').updatedAt }
    await legacy.bookmarks.put(bm('legacy-bookmark'))
    await legacy.wallpapers.put(wallpaper)
    await legacy.widgets.put(widget)
    await legacy.migrations.put({ id: 'grid-widgets' })

    expect(await db.bookmarks.get('legacy-bookmark')).toEqual(bm('legacy-bookmark'))
    expect(await db.wallpapers.get(wallpaper.id)).toEqual(wallpaper)
    expect(await db.widgets.get(widget.id)).toEqual(widget)
    expect(await db.migrations.get('grid-widgets')).toBeDefined()
    expect(await db.migrations.get('database-rename')).toBeDefined()
    expect(await legacy.bookmarks.get('legacy-bookmark')).toBeDefined()
  } finally {
    legacy.close()
    await Promise.all([db.wallpapers.clear(), db.widgets.clear(), db.migrations.clear()])
  }
})

describe('applyMergedData', () => {
  beforeEach(async () => {
    await db.bookmarks.clear()
    await db.tags.clear()
    await db.tabGroups.clear()
    await db.tabGroupItems.clear()
    await db.widgets.clear()
  })

  it('写入合并结果', async () => {
    await applyMergedData(() => ({
      bookmarks: [bm('a'), bm('b')],
      tags: [],
      tabGroups: [],
      tabGroupItems: [],
      widgets: [],
    }))

    const all = await db.bookmarks.toArray()
    expect(all).toHaveLength(2)
  })

  it('删除合并结果里不存在的记录', async () => {
    await db.bookmarks.bulkPut([bm('a'), bm('old')])

    await applyMergedData(() => ({
      bookmarks: [bm('a')],
      tags: [],
      tabGroups: [],
      tabGroupItems: [],
      widgets: [],
    }))

    const ids = (await db.bookmarks.toArray()).map((x) => x.id)
    expect(ids).toEqual(['a'])
  })

  it('保留墓碑记录（墓碑在合并结果里，不能被当成垃圾删掉）', async () => {
    const tombstone: Bookmark = {
      ...bm('gone'),
      deletedAt: '2027-01-05T00:00:00.000Z',
      updatedAt: '2027-01-05T00:00:00.000Z',
    }

    await applyMergedData(() => ({
      bookmarks: [bm('a'), tombstone],
      tags: [],
      tabGroups: [],
      tabGroupItems: [],
      widgets: [],
    }))

    const all = await db.bookmarks.toArray()
    expect(all).toHaveLength(2)
    expect(all.find((x) => x.id === 'gone')?.deletedAt).toBeDefined()
  })

  it('同一 ID 以合并结果为准（覆盖旧值）', async () => {
    await db.bookmarks.put(bm('a', '旧标题'))

    await applyMergedData(() => ({
      bookmarks: [{ ...bm('a', '新标题'), updatedAt: '2027-02-01T00:00:00.000Z' }],
      tags: [],
      tabGroups: [],
      tabGroupItems: [],
      widgets: [],
    }))

    const got = await db.bookmarks.get('a')
    expect(got?.title).toBe('新标题')
  })

  it('远端请求期间新增或编辑的书签会进入事务内的合并和返回快照', async () => {
    const { mergeAll } = await import('../sync/merge')
    await db.bookmarks.put(bm('old'))
    const remote = { ...mergeAll({ bookmarks: [bm('old')], tags: [], tabGroups: [], tabGroupItems: [], widgets: [] }, null),
      schemaVersion: 1, deviceId: 'test', generatedAt: '2027-01-01T00:00:00.000Z' }
    await db.bookmarks.bulkPut([bm('new'), { ...bm('old', '本地新标题'), updatedAt: '2027-01-02T00:00:00.000Z' }])
    const result = await applyMergedData((local) => mergeAll(local, remote))
    expect(result.bookmarks.map((b) => b.id)).toEqual(['new', 'old'])
    expect(await db.bookmarks.get('new')).toEqual(bm('new'))
    expect((await db.bookmarks.get('old'))?.title).toBe('本地新标题')
  })

  it('对空合并结果不会误删——但也不会清空（空结果意味着本地也该空）', async () => {
    await db.bookmarks.bulkPut([bm('a')])

    // 合并结果为空 = 远端也没有 + 本地数据被视为垃圾，这种情况实际不会发生
    // （loadLocalData 一定会把本地数据带进合并结果），这里只确认行为可预期
    await applyMergedData(() => ({
      bookmarks: [],
      tags: [],
      tabGroups: [],
      tabGroupItems: [],
      widgets: [],
    }))

    expect(await db.bookmarks.count()).toBe(0)
  })
})


describe('appendBookmark', () => {
  beforeEach(async () => {
    await db.bookmarks.clear()
  })

  it('新书签排到现有最大 position 之后，忽略传入的旧 position', async () => {
    await db.bookmarks.bulkPut([
      { ...bm('a'), position: 1000 },
      { ...bm('b'), position: 2000 },
    ])
    const added = await appendBookmark({ ...bm('c'), position: 1000 })
    expect(added.position).toBe(3000)
    expect((await db.bookmarks.get('c'))?.position).toBe(3000)
  })

  it('并发添加不会拿到相同的 position', async () => {
    const { sortByPosition } = await import('../ordering')
    await Promise.all([
      appendBookmark(bm('x')),
      appendBookmark(bm('y')),
      appendBookmark(bm('z')),
    ])
    const positions = sortByPosition(await db.bookmarks.toArray()).map((b) => b.position)
    expect(positions).toEqual([1000, 2000, 3000])
  })

  it('忽略已删除书签占用的 position', async () => {
    await db.bookmarks.bulkPut([
      { ...bm('a'), position: 1000 },
      { ...bm('gone'), position: 9000, deletedAt: '2027-01-01T00:00:00.000Z' },
    ])
    const added = await appendBookmark(bm('c'))
    expect(added.position).toBe(2000)
  })
})

it('本机事务提交后只通知一次，回滚和同步回写不通知', async () => {
  const { setLocalSyncHandler } = await import('../sync/localChanges')
  const notify = vi.fn(async () => {})
  setLocalSyncHandler(notify)
  try {
    await db.transaction('rw', db.bookmarks, async () => {
      await db.bookmarks.put(bm('notify-a'))
      await db.bookmarks.put(bm('notify-b'))
      expect(notify).not.toHaveBeenCalled()
    })
    expect(notify).toHaveBeenCalledTimes(1)

    await expect(db.transaction('rw', db.bookmarks, async () => {
      await db.bookmarks.delete('notify-a')
      throw new Error('回滚')
    })).rejects.toThrow('回滚')
    expect(notify).toHaveBeenCalledTimes(1)

    await applyMergedData(() => ({
      bookmarks: [bm('from-remote')], tags: [], tabGroups: [], tabGroupItems: [], widgets: [],
    }))
    expect(notify).toHaveBeenCalledTimes(1)
  } finally {
    setLocalSyncHandler(undefined)
  }
})
