/**
 * Bento 网格的布局模型
 *
 * 网格里混着三种东西：书签、文件夹、小组件。它们尺寸不同（1×1 / 2×1 / 1×2 / 2×2），
 * 由 CSS Grid 的 `grid-column-end: span N` 实现跨格，`grid-auto-flow: row`
 * 按排序顺序摆放，避免书签回填到排在它之前的组件上方。
 *
 * 顺序和尺寸都记在这一份布局表里，而不是分散到各个实体上：
 *   - 书签的顺序已经由 position 管，文件夹和小组件再各搞一套会很难对齐
 *   - 布局属于本机偏好，不该跟着 WebDAV 同步到别的设备（屏幕大小不同）
 */

import type { Bookmark, TabGroup, WidgetState, LayoutMap } from '../types'

/** 网格项的标识前缀，用来区分三类东西 */
export type TileKind = 'bookmark' | 'folder' | 'widget'

export const TILE_ID = {
  bookmark: (id: string) => `bm:${id}`,
  folder: (id: string) => `folder:${id}`,
  widget: (id: string) => `widget:${id}`,
} as const

export function kindOf(tileId: string): TileKind {
  if (tileId.startsWith('folder:')) return 'folder'
  if (tileId.startsWith('widget:')) return 'widget'
  return 'bookmark'
}

/** 从 tile id 里取出原始 id */
export function rawId(tileId: string): string {
  const i = tileId.indexOf(':')
  return i >= 0 ? tileId.slice(i + 1) : tileId
}

/*
  TileLayout / LayoutMap 定义在 types.ts 里。
  因为 RemoteSnapshot 也要带布局，而 types.ts 不能反向 import 这个文件
  （会成环），所以定义放底层，这里转出去让老调用方不用改。
*/
export type { TileLayout, LayoutMap } from '../types'

export const DEFAULT_SPAN = 1
export const MAX_SPAN = 4
/** 小组件默认占 2×1，不然内容挤不下 */
export const DEFAULT_WIDGET_SPAN = { w: 2, h: 1 }

const clampSpan = (n: number) => Math.min(MAX_SPAN, Math.max(1, Math.round(n)))

/**
 * 把书签、文件夹、小组件合并成一条有序的网格项列表。
 *
 * 关键规则：
 *   - 有 groupId 的书签不出现在顶层，它属于某个文件夹
 *   - 同一个 groupId 下的书签聚合成一个文件夹项
 *   - 空文件夹仍然要显示，否则用户建完文件夹就找不到了
 */
export interface GridTile {
  id: string
  kind: TileKind
  /** 书签项对应的书签 */
  bookmark?: Bookmark
  /** 文件夹项对应的分组与其中的书签 */
  group?: TabGroup
  members?: Bookmark[]
  /** 小组件项的实例 id */
  widgetId?: string
  /** 小组件的类型，用来决定默认尺寸 */
  widgetType?: string
  /**
   * 小组件实例本身（类型、色调、数据）。
   *
   * 直接带在网格项上，而不是让 WidgetTile 自己回 storage 查一遍：
   * 改色调后 storage 里的值变了但组件不会重挂载，
   * 回查的写法永远停在第一次读到的结果上。
   */
  widget?: WidgetState
}

/** 小组件的最小描述：id + 类型就够了，尺寸由布局表/默认值决定 */
export interface WidgetRef {
  id: string
  type: string
  /** 完整实例，带上后组件不必回 storage 自查 */
  state?: WidgetState
}

/** 布局计算用的网格项引用：id 必填，type 有就比从 id 猜更准 */
export interface TileRef {
  id: string
  widgetType?: string
}

/**
 * @param widgets 小组件列表，id 不带 widget: 前缀，前缀由这里统一加
 */
export function buildTiles(
  bookmarks: Bookmark[],
  groups: TabGroup[],
  widgets: Array<string | WidgetRef>,
  layout: LayoutMap
): GridTile[] {
  const tiles: GridTile[] = []

  const byGroup = new Map<string, Bookmark[]>()
  for (const b of bookmarks) {
    if (b.isArchived) continue
    if (b.groupId) {
      const arr = byGroup.get(b.groupId) ?? []
      arr.push(b)
      byGroup.set(b.groupId, arr)
    } else {
      tiles.push({ id: TILE_ID.bookmark(b.id), kind: 'bookmark', bookmark: b })
    }
  }

  for (const g of groups) {
    const members = byGroup.get(g.id) ?? []
    // 空文件夹也保留，否则刚建完就消失
    tiles.push({ id: TILE_ID.folder(g.id), kind: 'folder', group: g, members })
  }

  for (const w of widgets) {
    const ref: WidgetRef = typeof w === 'string' ? { id: w, type: '' } : w
    // 容忍传进来的 id 已经带前缀，避免调用方重复加
    const plain = rawId(ref.id)
    const state = typeof w === 'string' ? undefined : w.state
    tiles.push({
      id: TILE_ID.widget(plain),
      kind: 'widget',
      widgetId: plain,
      widgetType: ref.type || state?.type,
      widget: state,
    })
  }

  return sortTiles(tiles, layout)
}

/**
 * 按布局表排序。
 *
 * 没有布局记录的项（新加的书签、新导入的数据）要有个稳定位置：
 * 用「已有项的最大 order + 自己的序号」排到末尾，而不是按 id 哈希
 * ——哈希会让新书签随机插到中间，非常难找。
 */
export function sortTiles(tiles: GridTile[], layout: LayoutMap): GridTile[] {
  const orderOf = (id: string) => layout[id]?.order ?? Number.POSITIVE_INFINITY

  const known = tiles.filter((t) => layout[t.id]).sort((a, b) => orderOf(a.id) - orderOf(b.id))

  const unknown = tiles.filter((t) => !layout[t.id])
  if (unknown.length === 0) return known

  const maxOrder = known.length ? Math.max(...known.map((t) => orderOf(t.id))) : 0
  const tail = unknown.map((t, i) => ({ t, order: maxOrder + (i + 1) }))
  tail.sort((a, b) => a.order - b.order)

  // 保持已有项在前、未知项在后的稳定顺序，不混排
  return [...known, ...tail.map((x) => x.t)]
}

/**
 * 每种小组件推荐的初始尺寸。
 *
 * 「默认大小」必须按内容定，不能一律 2×1：
 * 日历要显示 6 行日期，1 格高根本放不下；而番茄钟只有两行字，
 * 给 2×2 会空一大片。列表类给 2×2 才装得下 5 条。
 */
export const WIDGET_DEFAULT_SPAN: Record<string, { w: number; h: number }> = {
  clock: { w: 2, h: 1 },
  calendar: { w: 2, h: 2 },
  countdown: { w: 1, h: 1 },
  offwork: { w: 2, h: 1 },
  pomodoro: { w: 1, h: 2 },
  timer: { w: 1, h: 2 },
  note: { w: 2, h: 2 },
  todo: { w: 2, h: 2 },
  habit: { w: 1, h: 2 },
  worldclock: { w: 1, h: 2 },
  quote: { w: 2, h: 1 },
  recent: { w: 2, h: 2 },
  top: { w: 2, h: 2 },
  stats: { w: 2, h: 1 },
  sync: { w: 2, h: 1 },
  record: { w: 2, h: 2 },
  text: { w: 2, h: 1 },
  capture: { w: 2, h: 1 },
}

/** 按 tileId 推默认尺寸。书签/文件夹恒为 1×1，组件从 id 里猜类型 */
export function defaultSpanFor(tileId: string): { w: number; h: number } {
  if (kindOf(tileId) !== 'widget') return { w: DEFAULT_SPAN, h: DEFAULT_SPAN }
  const id = rawId(tileId)
  // 组件实例 id 形如 <type>-<时间戳>、w-<type>，或就是类型名本身
  for (const [type, span] of Object.entries(WIDGET_DEFAULT_SPAN)) {
    if (id === type || id.startsWith(`${type}-`) || id === `w-${type}`) return span
  }
  return { ...DEFAULT_WIDGET_SPAN }
}

/**
 * 手机表面用的版本：优先按 type 查表，取不到再退回按 id 猜。
 *
 * 网格里能拿到 `tile.widgetType` 时就该走这条——id 的命名约定一旦变
 * （导入的旧数据、用户手改），从 id 猜就会失手退回 1×1。
 */
export function naturalSpan(widgetType?: string, tileId?: string): { w: number; h: number } {
  if (widgetType && WIDGET_DEFAULT_SPAN[widgetType]) return WIDGET_DEFAULT_SPAN[widgetType]
  return defaultSpanFor(tileId ?? '')
}

/**
 * 只按类型算默认尺寸。
 *
 * 网格渲染时很多情况下拿到的是组件实例 id，但更可靠的来源是组件本身的
 * type 字段——id 的命名约定一旦变（比如导入的旧数据）就会匹配失败。
 */
export function defaultSpanForType(type: string): { w: number; h: number } {
  return WIDGET_DEFAULT_SPAN[type] ?? { ...DEFAULT_WIDGET_SPAN }
}

/**
 * 取某项的尺寸，缺失时按默认值。
 * @param type 小组件的类型。有它就直接按类型查表，比从 id 猜可靠得多
 */
export function spanOf(
  tileId: string,
  layout: LayoutMap,
  type?: string
): { w: number; h: number } {
  if (kindOf(tileId) !== 'widget') return { w: DEFAULT_SPAN, h: DEFAULT_SPAN }
  const l = layout[tileId]
  if (l) return { w: clampSpan(l.w), h: clampSpan(l.h) }
  if (type) return defaultSpanForType(type)
  return defaultSpanFor(tileId)
}

/** 改某项尺寸，其余项不变 */
export function setSpan(layout: LayoutMap, tileId: string, w: number, h: number): LayoutMap {
  const cur = layout[tileId]
  return {
    ...layout,
    [tileId]: {
      w: clampSpan(w),
      h: clampSpan(h),
      order: cur?.order ?? nextOrder(layout),
    },
  }
}

export function nextOrder(layout: LayoutMap): number {
  const orders = Object.values(layout).map((l) => l.order)
  return (orders.length ? Math.max(...orders) : 0) + 1
}

/**
 * 拖拽重排：把 fromId 插到 toId 的位置。
 *
 * 直接重排整张布局表的 order（1,2,3…），而不是像书签 position 那样算中点。
 * 原因是这张表本来就在本机 settings 里、不参与同步，
 * 全量重排没有「刷新一堆 updatedAt 触发同步误判」的顾虑，
 * 而且网格项数量级小得多，重排成本可以忽略。
 */
export function reorderLayout(
  layout: LayoutMap,
  /** 当前网格项。要带 widgetType，没布局记录的新项才能拿到正确的默认尺寸 */
  live: Array<string | TileRef>,
  fromId: string,
  toId: string,
  placement?: 'before' | 'after'
): LayoutMap {
  const ids = live.map((t) => (typeof t === 'string' ? t : t.id))
  const typeOf = (id: string) => {
    const hit = live.find((t) => typeof t !== 'string' && t.id === id)
    return typeof hit === 'string' || !hit ? undefined : hit.widgetType
  }

  const from = ids.indexOf(fromId)
  const to = ids.indexOf(toId)
  if (from < 0 || to < 0 || from === to) return layout

  const next = [...ids]
  const [moved] = next.splice(from, 1)
  if (moved === undefined) return layout
  // 指定前后位置时，先移除源项，再计算目标位置，避免索引偏移。
  const insertAt = placement ? next.indexOf(toId) + (placement === 'after' ? 1 : 0) : to
  if (insertAt === from) return layout
  next.splice(insertAt, 0, moved)

  const out: LayoutMap = { ...layout }
  next.forEach((id, i) => {
    out[id] = { ...spanOf(id, layout, typeOf(id)), order: i + 1 }
  })
  return out
}

/**
 * 丢弃已经不存在的项，并把 order 压实。
 * 布局表只增不减会越来越臃肿，且 order 会出现大量空洞。
 *
 * @param live 当前还在的网格项。要带上 widgetType——新项补布局时得按内容
 *   取默认尺寸，写死 1×1 会让「每个组件有默认大小」永远失效：
 *   补记录发生在首帧之后，而 spanOf 一旦查到记录就不再看默认值表了。
 */
export function pruneLayout(layout: LayoutMap, live: Array<string | TileRef>): LayoutMap {
  const refs: TileRef[] = live.map((t) => (typeof t === 'string' ? { id: t } : t))
  const out: LayoutMap = {}
  const sorted = refs
    .filter((t) => layout[t.id])
    .sort((a, b) => (layout[a.id]?.order ?? 0) - (layout[b.id]?.order ?? 0))

  sorted.forEach((t, i) => {
    const cur = layout[t.id]
    if (cur) out[t.id] = { w: cur.w, h: cur.h, order: i + 1 }
  })

  // live 里有、但布局表里没有的，补到末尾，保持稳定
  let next = sorted.length + 1
  for (const t of refs) {
    if (out[t.id]) continue
    const span = naturalSpan(t.widgetType, t.id)
    out[t.id] = { w: span.w, h: span.h, order: next++ }
  }
  return out
}
