/**
 * 拖拽排序的位置计算
 *
 * 关键设计：拖拽后只改被拖动那一项的 position，不动其它项。
 *
 * 为什么不用「重排成 0,1,2…」：
 *   每改一项都要刷新 updatedAt，而同步引擎按 updatedAt 判断变更。
 *   一次拖拽若把 50 个书签的 updatedAt 全刷新，就会向 WebDAV 推送
 *   50 条「变更」，其它设备拉取后也会跟着改，白白产生大量冲突记录。
 *
 * 做法：新位置取前后邻居的中间值。
 *   before=1000, after=2000 → 新值 1500
 *   下次拖到 1000 和 1500 之间 → 1250
 *   浮点数能撑很久；万一精度耗尽（差值小于阈值）才做一次全量重排。
 */

import type { Bookmark } from './types'

/** 新建书签时的 position 步长，留出插入空间 */
export const POSITION_STEP = 1000

/** 相邻 position 差值小于这个数就触发重排，避免浮点精度耗尽 */
const MIN_GAP = 0.0001

/** 按 position 排序，缺省 position 的书签用 created_at 折算，保证顺序稳定 */
export function sortByPosition(bookmarks: Bookmark[]): Bookmark[] {
  return [...bookmarks].sort((a, b) => {
    const pa = a.position ?? fallbackPosition(a)
    const pb = b.position ?? fallbackPosition(b)
    if (pa !== pb) return pa - pb
    // position 相同时按创建时间，避免顺序抖动
    return a.createdAt.localeCompare(b.createdAt)
  })
}

/**
 * 没有 position 的老数据用创建时间折算一个值。
 *
 * 直接用毫秒时间戳，而不是取负：position 是升序，越早创建的时间戳越小，
 * 正好排前面，语义一致。取负会反过来，让新书签跑到最前。
 *
 * 时间戳量级在 1.8e12，远大于 POSITION_STEP，所以显式设过 position 的
 * 书签（1000、2000…）会排在所有老数据之前——这符合预期：
 * 用户手动排过的顺序，优先于未排过的。
 */
function fallbackPosition(b: Bookmark): number {
  return new Date(b.createdAt).getTime()
}

export interface RepositionResult {
  /** 需要更新的书签 id → 新 position */
  updates: Array<{ id: string; position: number }>
  /** 是否触发了全量重排 */
  rebalanced: boolean
}

/**
 * 计算把 `activeId` 移动到 `overId` 位置后，各项应有的 position。
 *
 * @param ordered 当前已按 position 排好序的列表
 * @param activeId 被拖动的项
 * @param overId 落点项
 * @param insertAfter true 表示放在 overId 之后，false 表示之前
 */
export function computeReposition(
  ordered: Bookmark[],
  activeId: string,
  overId: string,
  insertAfter: boolean
): RepositionResult {
  const without = ordered.filter((b) => b.id !== activeId)
  const targetIndex = without.findIndex((b) => b.id === overId)

  // 落点不存在（理论上不该发生），保持原样
  if (targetIndex === -1) return { updates: [], rebalanced: false }

  // 决定插入后，新项的前后邻居
  const insertIndex = insertAfter ? targetIndex + 1 : targetIndex
  const prev = without[insertIndex - 1]
  const next = without[insertIndex]

  const posOf = (b: Bookmark | undefined) =>
    b ? (b.position ?? fallbackPosition(b)) : undefined

  const prevPos = posOf(prev)
  const nextPos = posOf(next)

  // 插到最前
  if (prevPos === undefined && nextPos !== undefined) {
    return { updates: [{ id: activeId, position: nextPos - POSITION_STEP }], rebalanced: false }
  }

  // 插到最后
  if (prevPos !== undefined && nextPos === undefined) {
    return { updates: [{ id: activeId, position: prevPos + POSITION_STEP }], rebalanced: false }
  }

  // 中间：取前后中点
  if (prevPos !== undefined && nextPos !== undefined) {
    const gap = nextPos - prevPos
    if (gap < MIN_GAP) {
      // 精度耗尽，做一次全量重排
      return rebalance(without, insertIndex, activeId)
    }
    return { updates: [{ id: activeId, position: prevPos + gap / 2 }], rebalanced: false }
  }

  // 列表为空
  return { updates: [{ id: activeId, position: POSITION_STEP }], rebalanced: false }
}

/** 全量重新分配 position，间距回到 POSITION_STEP */
function rebalance(
  without: Bookmark[],
  insertIndex: number,
  activeId: string
): RepositionResult {
  const orderedIds = [
    ...without.slice(0, insertIndex).map((b) => b.id),
    activeId,
    ...without.slice(insertIndex).map((b) => b.id),
  ]
  return {
    updates: orderedIds.map((id, i) => ({ id, position: (i + 1) * POSITION_STEP })),
    rebalanced: true,
  }
}

/** 追加到末尾时应给的 position */
export function nextPosition(bookmarks: Bookmark[]): number {
  if (bookmarks.length === 0) return POSITION_STEP
  const max = Math.max(
    ...bookmarks.map((b) => b.position ?? fallbackPosition(b))
  )
  return max + POSITION_STEP
}
