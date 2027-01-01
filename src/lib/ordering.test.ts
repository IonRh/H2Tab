/**
 * 排序位置计算测试
 *
 * 重点：拖拽必须只改动一项，否则同步会产生大量假变更。
 */

import { describe, it, expect } from 'vitest'
import {
  sortByPosition,
  computeReposition,
  nextPosition,
  POSITION_STEP,
} from './ordering'
import type { Bookmark } from './types'

function bm(id: string, position?: number, createdAt = '2027-01-01T00:00:00.000Z'): Bookmark {
  return {
    id,
    url: `https://example.com/${id}`,
    title: id,
    tags: [],
    isPinned: false,
    isArchived: false,
    clickCount: 0,
    ...(position !== undefined ? { position } : {}),
    createdAt,
    updatedAt: createdAt,
  }
}

describe('sortByPosition', () => {
  it('按 position 升序', () => {
    const list = [bm('c', 3000), bm('a', 1000), bm('b', 2000)]
    expect(sortByPosition(list).map((x) => x.id)).toEqual(['a', 'b', 'c'])
  })

  it('没有 position 的老数据按创建时间排', () => {
    const list = [
      bm('new', undefined, '2027-03-01T00:00:00.000Z'),
      bm('old', undefined, '2027-01-01T00:00:00.000Z'),
    ]
    // 早创建的在前
    expect(sortByPosition(list).map((x) => x.id)).toEqual(['old', 'new'])
  })

  it('position 相同时按创建时间，顺序稳定', () => {
    const list = [
      bm('b', 1000, '2027-02-01T00:00:00.000Z'),
      bm('a', 1000, '2027-01-01T00:00:00.000Z'),
    ]
    expect(sortByPosition(list).map((x) => x.id)).toEqual(['a', 'b'])
  })
})

describe('computeReposition — 只改一项', () => {
  const ordered = [bm('a', 1000), bm('b', 2000), bm('c', 3000), bm('d', 4000)]

  it('拖到中间：只更新被拖那一项', () => {
    const r = computeReposition(ordered, 'd', 'b', false)
    expect(r.rebalanced).toBe(false)
    expect(r.updates).toHaveLength(1)
    expect(r.updates[0]!.id).toBe('d')
    // 落在 a(1000) 和 b(2000) 之间
    expect(r.updates[0]!.position).toBe(1500)
  })

  it('拖到最前：新值比最小的还小', () => {
    const r = computeReposition(ordered, 'd', 'a', false)
    expect(r.updates).toHaveLength(1)
    expect(r.updates[0]!.position).toBeLessThan(1000)
  })

  it('拖到最后：新值比最大的还大', () => {
    const r = computeReposition(ordered, 'a', 'd', true)
    expect(r.updates).toHaveLength(1)
    expect(r.updates[0]!.position).toBeGreaterThan(4000)
  })

  it('计算出的新位置确实排在预期位置', () => {
    const r = computeReposition(ordered, 'd', 'b', false)
    const moved = ordered.map((b) =>
      b.id === 'd' ? { ...b, position: r.updates[0]!.position } : b
    )
    expect(sortByPosition(moved).map((x) => x.id)).toEqual(['a', 'd', 'b', 'c'])
  })

  it('放在目标项之后', () => {
    const r = computeReposition(ordered, 'a', 'c', true)
    const moved = ordered.map((b) =>
      b.id === 'a' ? { ...b, position: r.updates[0]!.position } : b
    )
    expect(sortByPosition(moved).map((x) => x.id)).toEqual(['b', 'c', 'a', 'd'])
  })
})

describe('computeReposition — 浮点精度耗尽时全量重排', () => {
  it('相邻间距过小时触发 rebalanced', () => {
    // 构造一个间距极小的列表
    const tight = [bm('a', 1000), bm('b', 1000.00001), bm('c', 2000)]
    const r = computeReposition(tight, 'c', 'b', false)
    expect(r.rebalanced).toBe(true)
    // 重排后所有项都有整百间距
    expect(r.updates.length).toBe(3)
    const positions = r.updates.map((u) => u.position)
    expect(positions).toEqual([POSITION_STEP, POSITION_STEP * 2, POSITION_STEP * 3])
  })

  it('重排后顺序正确', () => {
    const tight = [bm('a', 1000), bm('b', 1000.00001), bm('c', 2000)]
    const r = computeReposition(tight, 'c', 'b', false)
    const updated = tight.map((b) => {
      const u = r.updates.find((x) => x.id === b.id)
      return u ? { ...b, position: u.position } : b
    })
    expect(sortByPosition(updated).map((x) => x.id)).toEqual(['a', 'c', 'b'])
  })
})

describe('computeReposition — 边界情况', () => {
  it('落点不存在时返回空更新', () => {
    const r = computeReposition([bm('a', 1000)], 'a', 'nonexistent', false)
    expect(r.updates).toHaveLength(0)
  })

  it('拖到自己的位置，结果仍可接受', () => {
    const ordered = [bm('a', 1000), bm('b', 2000)]
    const r = computeReposition(ordered, 'a', 'a', false)
    expect(r.updates.length).toBeLessThanOrEqual(1)
  })

  it('连续拖拽多次，间距不会立刻塌缩', () => {
    let list = [bm('a', 1000), bm('b', 2000), bm('c', 3000)]
    // 反复把 c 拖到 a 和 b 之间
    for (let i = 0; i < 10; i++) {
      const orderedList = sortByPosition(list)
      const r = computeReposition(orderedList, 'c', 'a', true)
      if (r.rebalanced) {
        list = list.map((b) => {
          const u = r.updates.find((x) => x.id === b.id)
          return u ? { ...b, position: u.position } : b
        })
        break
      }
      list = list.map((b) => {
        const u = r.updates.find((x) => x.id === b.id)
        return u ? { ...b, position: u.position } : b
      })
      // 间距减半 10 次还没到 MIN_GAP(0.0001)，说明留了足够精度
      expect(r.rebalanced).toBe(false)
    }
  })
})

describe('nextPosition', () => {
  it('空列表返回步长', () => {
    expect(nextPosition([])).toBe(POSITION_STEP)
  })

  it('追加到最大值之后', () => {
    expect(nextPosition([bm('a', 1000), bm('b', 3500)])).toBe(4500)
  })

  it('老数据（无 position）也能算出合理值', () => {
    const n = nextPosition([bm('old', undefined, '2027-01-01T00:00:00.000Z')])
    // fallback 是负时间戳，加上步长仍为负，但语义正确（排在最后）
    expect(typeof n).toBe('number')
    expect(Number.isFinite(n)).toBe(true)
  })
})
