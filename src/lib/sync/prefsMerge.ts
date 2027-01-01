/**
 * 偏好与布局的合并
 *
 * 两者规则不同，所以没塞进 merge.ts 的通用实体合并里：
 *
 *   偏好（appearance.*）—— 按 key 逐条比 updatedAt，较新者胜。
 *   等价于「谁最后改了这个字段听谁的」，字段之间互不干扰。
 *
 *   布局（layout）—— 只补本机没有的项，绝不覆盖本机已有的顺序。
 *   因为屏幕尺寸因人而异：强行把另一台机器排的格子搬过来，
 *   只会让本机的书签错位。但本机没有的项（比如另一台新增的组件）
 *   得补进来，否则那个组件会落到网格末尾。
 */

import type { LayoutMap, SyncPref } from '../types'
import type { PrefMap } from './prefs'

export interface PrefMergeResult {
  merged: PrefMap
  /** 远端更赢、需要应用到本地设置里的字段 */
  changedLocally: Record<string, unknown>
  /** 本地更赢、需要推回远端的字段 */
  toPush: SyncPref[]
  pulledCount: number
  /** 有没有真正发生本地变更 */
  dirty: boolean
}

/** 按 key 合并两组偏好 */
export function mergePrefs(local: PrefMap, remote: SyncPref[]): PrefMergeResult {
  const merged: PrefMap = { ...local }
  const changedLocally: Record<string, unknown> = {}
  const toPush: SyncPref[] = []
  let pulledCount = 0

  for (const r of remote) {
    if (!r?.key) continue
    const l = local[r.key]

    // 只在远端有 → 采纳
    if (!l) {
      merged[r.key] = { key: r.key, value: r.value, updatedAt: r.updatedAt }
      changedLocally[r.key] = r.value
      pulledCount++
      continue
    }

    if (r.updatedAt > l.updatedAt) {
      // 远端更新 → 采纳，并记下要同步到设置对象里
      merged[r.key] = { key: r.key, value: r.value, updatedAt: r.updatedAt }
      changedLocally[r.key] = r.value
      pulledCount++
    } else if (r.updatedAt < l.updatedAt) {
      // 本地更新 → 推回去
      toPush.push({ key: l.key, value: l.value, updatedAt: l.updatedAt })
    }
    // 时间相同视为同一版本，什么都不做
  }

  return {
    merged,
    changedLocally,
    toPush,
    pulledCount,
    dirty: Object.keys(changedLocally).length > 0,
  }
}

export interface LayoutMergeResult {
  merged: LayoutMap
  /** 从远端补进本机的项数 */
  pulledCount: number
}

/**
 * 合并布局。
 *
 * 规则：本机已有的项一律保留，只把本机没有的补进来。
 * 这样另一台设备加的组件/书签在本机也会出现在合理位置，
 * 但不会打乱用户在本机拖好的顺序。
 */
export function mergeLayout(local: LayoutMap, remote: LayoutMap | undefined): LayoutMergeResult {
  if (!remote) return { merged: local, pulledCount: 0 }

  const merged: LayoutMap = { ...local }
  let pulledCount = 0

  for (const [tileId, span] of Object.entries(remote)) {
    if (!span || typeof span !== 'object') continue
    if (merged[tileId]) continue
    merged[tileId] = span
    pulledCount++
  }

  return { merged, pulledCount }
}

/**
 * 把合并后的偏好条目转成远端快照要的数组形式。
 * 只挑出真正有值的项，避免把空对象写进文件。
 */
export function prefsToRemote(map: PrefMap): SyncPref[] {
  return Object.values(map)
    .filter((e) => e && e.key)
    .map((e) => ({ key: e.key, value: e.value, updatedAt: e.updatedAt }))
}
