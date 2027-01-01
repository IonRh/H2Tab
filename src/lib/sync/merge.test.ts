/**
 * 合并引擎测试
 *
 * 同步是这类工具最容易出错的地方，且出错方式是静默丢数据。
 * 这里把每种合并情形都钉住，改逻辑时能立刻发现回归。
 */

import { describe, it, expect } from 'vitest'
import { mergeAll, purgeTombstones } from './merge'
import type { Bookmark, RemoteSnapshot } from '../types'

const T = (iso: string) => iso

function bookmark(id: string, patch: Partial<Bookmark> = {}): Bookmark {
  return {
    id,
    url: `https://example.com/${id}`,
    title: `书签 ${id}`,
    tags: [],
    isPinned: false,
    isArchived: false,
    clickCount: 0,
    createdAt: T('2027-01-01T00:00:00.000Z'),
    updatedAt: T('2027-01-01T00:00:00.000Z'),
    ...patch,
  }
}

function remote(patch: Partial<RemoteSnapshot> = {}): RemoteSnapshot {
  return {
    schemaVersion: 1,
    deviceId: 'other',
    generatedAt: T('2027-01-01T00:00:00.000Z'),
    bookmarks: [],
    tags: [],
    tabGroups: [],
    tabGroupItems: [],
    widgets: [],
    ...patch,
  }
}

const emptyLocal = { bookmarks: [], tags: [], tabGroups: [], tabGroupItems: [], widgets: [] }

describe('mergeAll — 书签', () => {
  it('本地新增的书签保留并标记待推送', () => {
    const local = { ...emptyLocal, bookmarks: [bookmark('a')] }
    const result = mergeAll(local, remote())

    expect(result.bookmarks).toHaveLength(1)
    expect(result.bookmarks[0]?.id).toBe('a')
    expect(result.pushCount).toBe(1)
    expect(result.pulledCount).toBe(0)
  })

  it('远端新增的书签被拉取到本地', () => {
    const result = mergeAll(emptyLocal, remote({ bookmarks: [bookmark('b')] }))

    expect(result.bookmarks).toHaveLength(1)
    expect(result.bookmarks[0]?.id).toBe('b')
    expect(result.pulledCount).toBe(1)
  })

  it('两端都有且时间相同 → 视为同一版本，不算冲突', () => {
    const local = { ...emptyLocal, bookmarks: [bookmark('a')] }
    const result = mergeAll(local, remote({ bookmarks: [bookmark('a')] }))

    expect(result.bookmarks).toHaveLength(1)
    expect(result.conflicts).toHaveLength(0)
  })

  it('本地更新 → 本地胜出', () => {
    const local = {
      ...emptyLocal,
      bookmarks: [bookmark('a', { title: '本地新标题', updatedAt: T('2027-01-02T00:00:00.000Z') })],
    }
    const result = mergeAll(
      local,
      remote({ bookmarks: [bookmark('a', { title: '远端旧标题' })] })
    )

    expect(result.bookmarks[0]?.title).toBe('本地新标题')
    expect(result.conflicts).toHaveLength(1)
    expect(result.conflicts[0]?.resolution).toBe('local')
  })

  it('远端更新 → 远端胜出', () => {
    const local = { ...emptyLocal, bookmarks: [bookmark('a', { title: '本地旧标题' })] }
    const result = mergeAll(
      local,
      remote({
        bookmarks: [bookmark('a', { title: '远端新标题', updatedAt: T('2027-01-05T00:00:00.000Z') })],
      })
    )

    expect(result.bookmarks[0]?.title).toBe('远端新标题')
    expect(result.conflicts[0]?.resolution).toBe('remote')
  })

  it('两台设备各改不同书签 → 两条修改都不丢失（关键场景）', () => {
    // 这正是整文件覆盖会丢数据的典型情况
    const local = {
      ...emptyLocal,
      bookmarks: [bookmark('a', { title: 'A 改了 a', updatedAt: T('2027-01-02T00:00:00.000Z') }), bookmark('b')],
    }
    const result = mergeAll(
      local,
      remote({
        bookmarks: [bookmark('a'), bookmark('b', { title: 'B 改了 b', updatedAt: T('2027-01-03T00:00:00.000Z') })],
      })
    )

    const byId = new Map(result.bookmarks.map((x) => [x.id, x]))
    expect(byId.get('a')?.title).toBe('A 改了 a')
    expect(byId.get('b')?.title).toBe('B 改了 b')
  })

  it('本地删除（墓碑）会传播到远端，书签不会复活', () => {
    const local = {
      ...emptyLocal,
      bookmarks: [bookmark('a', { deletedAt: T('2027-01-05T00:00:00.000Z'), updatedAt: T('2027-01-05T00:00:00.000Z') })],
    }
    const result = mergeAll(local, remote({ bookmarks: [bookmark('a')] }))

    // 墓碑时间更新，应胜出
    expect(result.bookmarks[0]?.deletedAt).toBe(T('2027-01-05T00:00:00.000Z'))
  })

  it('远端删除会同步到本地', () => {
    const local = { ...emptyLocal, bookmarks: [bookmark('a')] }
    const result = mergeAll(
      local,
      remote({
        bookmarks: [bookmark('a', { deletedAt: T('2027-01-09T00:00:00.000Z'), updatedAt: T('2027-01-09T00:00:00.000Z') })],
      })
    )

    expect(result.bookmarks[0]?.deletedAt).toBeDefined()
  })

  it('一侧删除、一侧修改 → 修改时间较新者为准', () => {
    // 本地在删除之后又做了修改，说明用户想留下它
    const local = {
      ...emptyLocal,
      bookmarks: [bookmark('a', { title: '又改回来了', updatedAt: T('2027-02-01T00:00:00.000Z') })],
    }
    const result = mergeAll(
      local,
      remote({
        bookmarks: [bookmark('a', { deletedAt: T('2027-01-15T00:00:00.000Z'), updatedAt: T('2027-01-15T00:00:00.000Z') })],
      })
    )

    expect(result.bookmarks[0]?.title).toBe('又改回来了')
    expect(result.bookmarks[0]?.deletedAt).toBeUndefined()
  })
})

describe('mergeAll — 标签与分组', () => {
  it('标签按名字合并，同名的取较新', () => {
    const local = {
      ...emptyLocal,
      tags: [
        { id: 'React', name: 'React', color: 'blue', clickCount: 0, createdAt: T('2027-01-01T00:00:00.000Z'), updatedAt: T('2027-01-02T00:00:00.000Z') },
      ],
    }
    const result = mergeAll(
      local,
      remote({
        tags: [
          { id: 'React', name: 'React', color: 'red', clickCount: 0, createdAt: T('2027-01-01T00:00:00.000Z'), updatedAt: T('2027-01-01T12:00:00.000Z') },
        ],
      })
    )

    expect(result.tags).toHaveLength(1)
    expect(result.tags[0]?.color).toBe('blue') // 本地更新
  })

  it('分组条目按 position 排序拉取', () => {
    const result = mergeAll(
      emptyLocal,
      remote({
        tabGroups: [{ id: 'g1', title: '昨天没看完', createdAt: T('2027-01-01T00:00:00.000Z'), updatedAt: T('2027-01-01T00:00:00.000Z') }],
        tabGroupItems: [
          { id: 'i1', groupId: 'g1', title: '页面一', url: 'https://a.com', position: 0, createdAt: T('2027-01-01T00:00:00.000Z'), updatedAt: T('2027-01-01T00:00:00.000Z') },
          { id: 'i2', groupId: 'g1', title: '页面二', url: 'https://b.com', position: 1, createdAt: T('2027-01-01T00:00:00.000Z'), updatedAt: T('2027-01-01T00:00:00.000Z') },
        ],
      })
    )

    expect(result.tabGroupItems).toHaveLength(2)
    expect(result.tabGroups).toHaveLength(1)
  })
})

describe('首次同步', () => {
  it('远端为 null 时全部以本地为准', () => {
    const local = { ...emptyLocal, bookmarks: [bookmark('a'), bookmark('b')] }
    const result = mergeAll(local, null)

    expect(result.bookmarks).toHaveLength(2)
    expect(result.pushCount).toBe(2)
    expect(result.pulledCount).toBe(0)
  })
})

describe('purgeTombstones', () => {
  it('清理超过保留期的墓碑，保留近期删除记录', () => {
    const recent = new Date(Date.now() - 5 * 86400_000).toISOString()
    const ancient = new Date(Date.now() - 60 * 86400_000).toISOString()

    const data = {
      bookmarks: [
        bookmark('活着的'),
        bookmark('刚删的', { deletedAt: recent, updatedAt: recent }),
        bookmark('很久前删的', { deletedAt: ancient, updatedAt: ancient }),
      ],
      tags: [],
      tabGroups: [],
      tabGroupItems: [],
      widgets: [],
    }

    const result = purgeTombstones(data, 30)
    const ids = result.bookmarks.map((b) => b.id)

    expect(ids).toContain('活着的')
    expect(ids).toContain('刚删的')
    expect(ids).not.toContain('很久前删的')
  })
})

describe('mergeAll — 小组件', () => {
  const widget = (id: string, patch: Record<string, unknown> = {}) => ({
    id,
    type: 'note' as const,
    updatedAt: T('2027-01-01T00:00:00.000Z'),
    ...patch,
  })

  it('便签正文是用户内容，必须跟着同步', () => {
    // 场景：A 电脑写了便签，B 电脑还没内容
    const local = { ...emptyLocal, widgets: [widget('w-note', { data: { text: '在 A 写的' } })] }
    const r = mergeAll(local, remote({ widgets: [] }))
    expect(r.widgets).toHaveLength(1)
    expect(r.widgets[0]?.data).toEqual({ text: '在 A 写的' })
    expect(r.pushCount).toBeGreaterThan(0)
  })

  it('两台设备改不同组件，两条修改都保留', () => {
    const local = {
      ...emptyLocal,
      widgets: [
        widget('w-a', { updatedAt: T('2027-01-02T00:00:00.000Z'), data: { text: 'A 改的' } }),
        widget('w-b', { updatedAt: T('2027-01-01T00:00:00.000Z'), data: { text: '旧' } }),
      ],
    }
    const r = mergeAll(
      local,
      remote({
        widgets: [
          widget('w-a', { updatedAt: T('2027-01-01T00:00:00.000Z'), data: { text: '旧' } }),
          widget('w-b', { updatedAt: T('2027-01-02T00:00:00.000Z'), data: { text: 'B 改的' } }),
        ],
      })
    )

    const byId = Object.fromEntries(r.widgets.map((w) => [w.id, w]))
    expect(byId['w-a']?.data).toEqual({ text: 'A 改的' })
    expect(byId['w-b']?.data).toEqual({ text: 'B 改的' })
  })

  it('内容相同只是时间戳不同，不记冲突', () => {
    const local = {
      ...emptyLocal,
      widgets: [widget('w-note', { updatedAt: T('2027-01-02T00:00:00.000Z'), data: { text: '一样' } })],
    }
    const r = mergeAll(
      local,
      remote({ widgets: [widget('w-note', { updatedAt: T('2027-01-01T00:00:00.000Z'), data: { text: '一样' } })] })
    )
    expect(r.conflicts).toHaveLength(0)
  })

  it('删除用墓碑传播，不会复活', () => {
    const iso = T('2027-01-02T00:00:00.000Z')
    // 本地删了（打了墓碑）
    const local = { ...emptyLocal, widgets: [widget('w-note', { deletedAt: iso, updatedAt: iso })] }
    // 远端还是活的旧版本
    const r = mergeAll(
      local,
      remote({ widgets: [widget('w-note', { updatedAt: T('2027-01-01T00:00:00.000Z') })] })
    )
    expect(r.widgets[0]?.deletedAt).toBe(iso)
  })

  it('远端没有 widgets 字段的旧快照能正常读', () => {
    const local = { ...emptyLocal, widgets: [widget('w-note')] }
    // 模拟 v1 快照：根本没有 widgets 字段
    const old = remote({ widgets: undefined as never })
    const r = mergeAll(local, old)
    expect(r.widgets).toHaveLength(1)
  })
})
