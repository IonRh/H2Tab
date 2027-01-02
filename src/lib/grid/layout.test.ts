import { describe, it, expect } from 'vitest'
import {
  buildTiles,
  sortTiles,
  spanOf,
  setSpan,
  reorderLayout,
  pruneLayout,
  TILE_ID,
  kindOf,
  rawId,
  nextOrder,
  DEFAULT_WIDGET_SPAN,
  defaultSpanFor,
  type LayoutMap,
} from './layout'
import type { Bookmark, TabGroup } from '../types'

const bm = (id: string, groupId?: string): Bookmark => ({
  id,
  url: `https://example.com/${id}`,
  title: `书签 ${id}`,
  tags: [],
  groupId,
  isPinned: false,
  isArchived: false,
  clickCount: 0,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
})

const grp = (id: string, title: string): TabGroup => ({
  id,
  title,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
})

describe('TILE_ID 与 kindOf', () => {
  it('三类前缀互不混淆', () => {
    expect(kindOf(TILE_ID.bookmark('a'))).toBe('bookmark')
    expect(kindOf(TILE_ID.folder('a'))).toBe('folder')
    expect(kindOf(TILE_ID.widget('a'))).toBe('widget')
  })

  it('id 里含冒号也能正确取出原始 id', () => {
    expect(rawId('bm:a:b:c')).toBe('a:b:c')
    expect(rawId('folder:x')).toBe('x')
  })

  it('没有前缀时原样返回', () => {
    expect(rawId('plain')).toBe('plain')
  })
})

describe('buildTiles', () => {
  it('未分组书签出现在顶层', () => {
    const tiles = buildTiles([bm('a')], [], [], {})
    expect(tiles).toHaveLength(1)
    expect(tiles[0]!.kind).toBe('bookmark')
  })

  it('分组的书签不单独出现，聚到文件夹里', () => {
    const tiles = buildTiles([bm('a', 'g1'), bm('b', 'g1')], [grp('g1', '工作')], [], {})
    expect(tiles).toHaveLength(1)
    expect(tiles[0]!.kind).toBe('folder')
    expect(tiles[0]!.members).toHaveLength(2)
  })

  it('空文件夹也要显示，否则建完就找不到了', () => {
    const tiles = buildTiles([], [grp('g1', '空夹')], [], {})
    expect(tiles).toHaveLength(1)
    expect(tiles[0]!.members).toEqual([])
  })

  it('归档的书签不出现在网格里', () => {
    const archived = { ...bm('a'), isArchived: true }
    expect(buildTiles([archived], [], [], {})).toHaveLength(0)
  })

  it('小组件按传入顺序加入', () => {
    const tiles = buildTiles([], [], [TILE_ID.widget('w1'), TILE_ID.widget('w2')], {})
    expect(tiles.map((t) => t.widgetId)).toEqual(['w1', 'w2'])
  })

  it('书签、文件夹、小组件能共存', () => {
    const tiles = buildTiles(
      [bm('a'), bm('b', 'g1')],
      [grp('g1', '夹')],
      [TILE_ID.widget('w1')],
      {}
    )
    expect(tiles).toHaveLength(3)
    expect(tiles.map((t) => t.kind).sort()).toEqual(['bookmark', 'folder', 'widget'])
  })
})

describe('sortTiles', () => {
  it('按布局表里的 order 排序', () => {
    const tiles = [
      { id: 'x', kind: 'bookmark' as const },
      { id: 'y', kind: 'bookmark' as const },
    ]
    const layout: LayoutMap = {
      x: { w: 1, h: 1, order: 2 },
      y: { w: 1, h: 1, order: 1 },
    }
    expect(sortTiles(tiles, layout).map((t) => t.id)).toEqual(['y', 'x'])
  })

  it('没有布局记录的项排到末尾，且保持稳定', () => {
    const tiles = [
      { id: 'known', kind: 'bookmark' as const },
      { id: 'n1', kind: 'bookmark' as const },
      { id: 'n2', kind: 'bookmark' as const },
    ]
    const layout: LayoutMap = { known: { w: 1, h: 1, order: 5 } }
    expect(sortTiles(tiles, layout).map((t) => t.id)).toEqual(['known', 'n1', 'n2'])
  })

  it('布局表全空时保持原始顺序', () => {
    const tiles = ['a', 'b', 'c'].map((id) => ({ id, kind: 'bookmark' as const }))
    expect(sortTiles(tiles, {}).map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('defaultSpanFor 按内容定默认尺寸', () => {
  it('日历要 2×2，6 行日期才装得下', () => {
    expect(defaultSpanFor(TILE_ID.widget('calendar-1735'))).toEqual({ w: 2, h: 2 })
  })

  it('时钟只要 2×1', () => {
    expect(defaultSpanFor(TILE_ID.widget('clock-1735'))).toEqual({ w: 2, h: 1 })
  })

  it('倒数日 1×1 就够', () => {
    expect(defaultSpanFor(TILE_ID.widget('countdown-9'))).toEqual({ w: 1, h: 1 })
  })

  it('便签和待办给 2×2，有地方写东西', () => {
    expect(defaultSpanFor(TILE_ID.widget('note-1'))).toEqual({ w: 2, h: 2 })
    expect(defaultSpanFor(TILE_ID.widget('todo-1'))).toEqual({ w: 2, h: 2 })
  })

  it('也认 w-clock 这种默认 id 写法', () => {
    expect(defaultSpanFor(TILE_ID.widget('w-clock'))).toEqual({ w: 2, h: 1 })
  })

  it('不认识的类型退回通用 2×1', () => {
    expect(defaultSpanFor(TILE_ID.widget('mystery-1'))).toEqual(DEFAULT_WIDGET_SPAN)
  })

  it('书签永远是 1×1', () => {
    expect(defaultSpanFor(TILE_ID.bookmark('x'))).toEqual({ w: 1, h: 1 })
    expect(defaultSpanFor(TILE_ID.folder('x'))).toEqual({ w: 1, h: 1 })
  })
})

describe('spanOf', () => {
  it('有记录时用记录值', () => {
    expect(spanOf('widget:a', { 'widget:a': { w: 2, h: 3, order: 1 } })).toEqual({ w: 2, h: 3 })
  })

  it('小组件默认 2×1，不然内容挤不下', () => {
    expect(spanOf(TILE_ID.widget('w'), {})).toEqual(DEFAULT_WIDGET_SPAN)
  })

  it.each([TILE_ID.bookmark('b'), TILE_ID.folder('f')])('旧布局不会放大固定图标 %s', (id) => {
    expect(spanOf(id, { [id]: { w: 3, h: 2, order: 1 } })).toEqual({ w: 1, h: 1 })
  })

  it('超出范围的尺寸被夹到 1-4', () => {
    expect(spanOf('widget:a', { 'widget:a': { w: 99, h: 0, order: 1 } })).toEqual({ w: 4, h: 1 })
  })
})

describe('setSpan', () => {
  it('只改目标项的尺寸', () => {
    const layout: LayoutMap = {
      a: { w: 1, h: 1, order: 1 },
      b: { w: 1, h: 1, order: 2 },
    }
    const next = setSpan(layout, 'a', 2, 2)
    expect(next.a).toEqual({ w: 2, h: 2, order: 1 })
    expect(next.b).toEqual(layout.b)
  })

  it('新项会自动分配 order', () => {
    const next = setSpan({ a: { w: 1, h: 1, order: 3 } }, 'new', 2, 1)
    expect(next.new?.order).toBe(4)
  })

  it('尺寸被夹到合法范围', () => {
    const next = setSpan({}, 'a', 0, 99)
    expect(next.a?.w).toBe(1)
    expect(next.a?.h).toBe(4)
  })
})

describe('reorderLayout', () => {
  const ids = ['a', 'b', 'c', 'd']

  it('把项向前移动', () => {
    const layout: LayoutMap = {}
    ids.forEach((id, i) => (layout[id] = { w: 1, h: 1, order: i + 1 }))

    const next = reorderLayout(layout, ids, 'd', 'b')
    const order = Object.entries(next)
      .sort((x, y) => x[1].order - y[1].order)
      .map(([id]) => id)
    expect(order).toEqual(['a', 'd', 'b', 'c'])
  })

  it('把项向后移动', () => {
    const layout: LayoutMap = {}
    ids.forEach((id, i) => (layout[id] = { w: 1, h: 1, order: i + 1 }))

    const next = reorderLayout(layout, ids, 'a', 'c')
    const order = Object.entries(next)
      .sort((x, y) => x[1].order - y[1].order)
      .map(([id]) => id)
    expect(order).toEqual(['b', 'c', 'a', 'd'])
  })

  it('可把组件两侧的图标都拖到组件之后', () => {
    const ids = ['bm:a', 'widget:clock', 'bm:b', 'bm:c']
    const first = reorderLayout({}, ids, 'bm:a', 'widget:clock', 'after')
    const last = reorderLayout({}, ids, 'bm:c', 'widget:clock', 'after')
    expect(first['bm:a']?.order).toBe(2)
    expect(last['bm:c']?.order).toBe(3)
    expect(first['widget:clock']?.order).toBe(1)
    expect(last['widget:clock']?.order).toBe(2)
  })

  it('组件前后的显式放置已满足时，不写入布局', () => {
    const layout = {}
    const ids = ['bm:a', 'widget:clock', 'bm:b']
    expect(reorderLayout(layout, ids, 'bm:a', 'widget:clock', 'before')).toBe(layout)
    expect(reorderLayout(layout, ids, 'bm:b', 'widget:clock', 'after')).toBe(layout)
  })

  it('移到自己身上时原样返回', () => {
    const layout: LayoutMap = { a: { w: 1, h: 1, order: 1 } }
    expect(reorderLayout(layout, ['a'], 'a', 'a')).toBe(layout)
  })

  it('id 不存在时原样返回，不破坏布局', () => {
    const layout: LayoutMap = { a: { w: 1, h: 1, order: 1 } }
    expect(reorderLayout(layout, ['a'], 'zzz', 'a')).toBe(layout)
  })

  it('重排时给没有布局记录的组件补正确默认尺寸', () => {
    // 拖一个刚加进来的日历组件，它还没有布局记录
    const next = reorderLayout(
      { a: { w: 1, h: 1, order: 1 } },
      ['a', { id: 'widget:cal-1', widgetType: 'calendar' }],
      'widget:cal-1',
      'a'
    )
    expect(next['widget:cal-1']).toEqual({ w: 2, h: 2, order: 1 })
    expect(next.a).toEqual({ w: 1, h: 1, order: 2 })
  })

  it('重排后尺寸保持不变', () => {
    const layout: LayoutMap = {
      'widget:a': { w: 2, h: 2, order: 1 },
      b: { w: 1, h: 1, order: 2 },
    }
    const next = reorderLayout(layout, ['widget:a', 'b'], 'b', 'widget:a')
    expect(next['widget:a']).toEqual({ w: 2, h: 2, order: 2 })
    expect(next.b).toEqual({ w: 1, h: 1, order: 1 })
  })
})

describe('pruneLayout', () => {
  it('丢掉已经不存在的项', () => {
    const layout: LayoutMap = {
      a: { w: 1, h: 1, order: 1 },
      gone: { w: 1, h: 1, order: 2 },
    }
    const next = pruneLayout(layout, ['a'])
    expect(Object.keys(next)).toEqual(['a'])
  })

  it('把 order 压实成连续序号', () => {
    const layout: LayoutMap = {
      a: { w: 1, h: 1, order: 10 },
      b: { w: 1, h: 1, order: 50 },
    }
    const next = pruneLayout(layout, ['a', 'b'])
    expect(next.a?.order).toBe(1)
    expect(next.b?.order).toBe(2)
  })

  it('live 里有但没有布局记录的项会补上', () => {
    const next = pruneLayout({}, ['new1'])
    expect(next.new1).toEqual({ w: 1, h: 1, order: 1 })
  })

  it('保留各自的尺寸', () => {
    const layout: LayoutMap = { a: { w: 3, h: 2, order: 7 } }
    expect(pruneLayout(layout, ['a']).a).toEqual({ w: 3, h: 2, order: 1 })
  })

  it('新组件按类型补默认尺寸，不是一律 1×1', () => {
    // 曾经的 bug：这里写死 1×1，首帧补记录后覆盖掉默认值表，日历/待办全被压成小格
    const next = pruneLayout({}, [{ id: 'widget:todo-1', widgetType: 'todo' }])
    expect(next['widget:todo-1']).toEqual({ w: 2, h: 2, order: 1 })
  })

  it('补记录时 type 优先于 id 猜测', () => {
    // id 故意取个猜不出类型的名字，验证走的是 widgetType 而不是字符串匹配
    const next = pruneLayout({}, [{ id: 'widget:x9f2', widgetType: 'calendar' }])
    expect(next['widget:x9f2']).toEqual({ w: 2, h: 2, order: 1 })
  })
})

describe('nextOrder', () => {
  it('空表从 1 开始', () => {
    expect(nextOrder({})).toBe(1)
  })

  it('取最大值加一', () => {
    expect(nextOrder({ a: { w: 1, h: 1, order: 4 } })).toBe(5)
  })
})


describe('多标签页新增书签', () => {
  it('旧页面计算布局不改变共享顺序，新书签稳定追加在末尾', () => {
    const old = [bm('a'), bm('b')]
    const current = [...old, bm('c')]
    const shared = pruneLayout({}, buildTiles(current, [], [], {}))
    const snapshot = structuredClone(shared)
    pruneLayout(shared, buildTiles(old, [], [], shared))
    expect(shared).toEqual(snapshot)
    expect(buildTiles(current, [], [], shared).map(t => t.id)).toEqual(current.map(b => TILE_ID.bookmark(b.id)))
  })
})

it('同步状态和书签概览采用书签管理的默认尺寸，保留已保存的尺寸', () => {
  const capture = defaultSpanFor(TILE_ID.widget('capture'))
  expect(capture).toEqual({ w: 2, h: 1 })
  for (const type of ['stats', 'sync']) {
    const id = TILE_ID.widget(type)
    expect(spanOf(id, {}, type)).toEqual(capture)
    expect(spanOf(id, { [id]: { w: 3, h: 2, order: 1 } }, type)).toEqual({ w: 3, h: 2 })
  }
})
