/**
 * 同步合并引擎
 *
 * 策略：按实体逐条做 updatedAt 比较，而不是整文件覆盖。
 * 原因：整文件 last-write-wins 会导致"设备 A 加了书签、设备 B 改了标题"
 * 时，先上传的那一端整批丢失。
 *
 * 逐条合并的规则：
 *   1. 只在本地存在        → 保留本地（稍后上传）
 *   2. 只在远端存在        → 加入本地
 *   3. 两边都有，updatedAt 不同 → 较新者胜
 *   4. 两边都有，updatedAt 相同 → 内容一致，忽略
 *   5. 两侧都标记删除      → 保留墓碑，稍后清理
 *   6. 一侧删除、一侧修改  → 以修改时间较新者为准（避免误删正在编辑的数据）
 */

import type {
  Bookmark,
  Tag,
  TabGroup,
  TabGroupItem,
  SyncWidget,
  RemoteSnapshot,
  ConflictRecord,
} from '../types'

/** 所有实体共有的字段，合并逻辑只需这些 */
interface Syncable {
  id: string
  updatedAt: string
  deletedAt?: string
}

export interface MergeOutcome<T> {
  /** 合并后的结果（本地应变成这个） */
  merged: T[]
  /** 需要写回远端的条目 */
  toPush: T[]
  conflicts: ConflictRecord[]
  /** 从远端带来的变更数 */
  pulledCount: number
}

/**
 * 通用合并。entityType 只用于冲突记录。
 */
function mergeEntity<T extends Syncable>(
  local: T[],
  remote: T[],
  entityType: ConflictRecord['entityType'],
  /** 判断两侧内容是否等价；等价则即使时间不同也不必记冲突 */
  isEqual?: (a: T, b: T) => boolean
): MergeOutcome<T> {
  const localMap = new Map(local.map((x) => [x.id, x]))
  const remoteMap = new Map(remote.map((x) => [x.id, x]))
  const allIds = new Set([...localMap.keys(), ...remoteMap.keys()])

  const merged: T[] = []
  const toPush: T[] = []
  const conflicts: ConflictRecord[] = []
  let pulledCount = 0

  for (const id of allIds) {
    const l = localMap.get(id)
    const r = remoteMap.get(id)

    // 只在本地
    if (l && !r) {
      merged.push(l)
      // 本地有、远端没有 → 需要推上去（包括本地墓碑，让远端也删掉）
      toPush.push(l)
      continue
    }

    // 只在远端
    if (!l && r) {
      merged.push(r)
      toPush.push(r) // 让本地库与远端对齐，同时把该条写回本地
      pulledCount++
      continue
    }

    // 两侧都有
    if (l && r) {
      if (l.updatedAt === r.updatedAt) {
        // 时间戳一致，视为同一版本
        merged.push(l)
        if (isEqual && !isEqual(l, r)) {
          // 时间相同但内容不同（理论上不该发生），保守取远端并记录
          merged[merged.length - 1] = r
          conflicts.push({
            entityType,
            id,
            localUpdatedAt: l.updatedAt,
            remoteUpdatedAt: r.updatedAt,
            resolution: 'remote',
          })
        }
        continue
      }

      const localNewer = l.updatedAt > r.updatedAt
      const winner = localNewer ? l : r
      merged.push(winner)

      if (localNewer) {
        toPush.push(l)
      } else {
        pulledCount++
      }

      // 只有真正的内容差异才记冲突，纯时间戳差异不算
      const differs = isEqual ? !isEqual(l, r) : true
      if (differs) {
        conflicts.push({
          entityType,
          id,
          localUpdatedAt: l.updatedAt,
          remoteUpdatedAt: r.updatedAt,
          resolution: localNewer ? 'local' : 'remote',
        })
      }
    }
  }

  return { merged, toPush, conflicts, pulledCount }
}

/** 判断两个书签内容是否一致（忽略 updatedAt 本身） */
function bookmarkEqual(a: Bookmark, b: Bookmark): boolean {
  return (
    a.url === b.url &&
    a.title === b.title &&
    (a.description ?? '') === (b.description ?? '') &&
    a.tags.join(',') === b.tags.join(',') &&
    (a.groupId ?? '') === (b.groupId ?? '') &&
    a.isPinned === b.isPinned &&
    a.isArchived === b.isArchived &&
    (a.deletedAt ?? '') === (b.deletedAt ?? '')
  )
}

function tagEqual(a: Tag, b: Tag): boolean {
  return a.name === b.name && (a.color ?? '') === (b.color ?? '') && (a.deletedAt ?? '') === (b.deletedAt ?? '')
}

function tabGroupEqual(a: TabGroup, b: TabGroup): boolean {
  return a.title === b.title && (a.deletedAt ?? '') === (b.deletedAt ?? '')
}

function widgetEqual(a: SyncWidget, b: SyncWidget): boolean {
  return (
    a.type === b.type &&
    (a.tone ?? 'auto') === (b.tone ?? 'auto') &&
    !!a.collapsed === !!b.collapsed &&
    // data 里是便签正文、待办清单这类自由结构，用序列化比较最省事
    JSON.stringify(a.data ?? {}) === JSON.stringify(b.data ?? {}) &&
    (a.deletedAt ?? '') === (b.deletedAt ?? '')
  )
}

function tabGroupItemEqual(a: TabGroupItem, b: TabGroupItem): boolean {
  return (
    a.title === b.title &&
    a.url === b.url &&
    a.position === b.position &&
    (a.deletedAt ?? '') === (b.deletedAt ?? '')
  )
}

export interface LocalData {
  bookmarks: Bookmark[]
  tags: Tag[]
  tabGroups: TabGroup[]
  tabGroupItems: TabGroupItem[]
  widgets: SyncWidget[]
}

export interface FullMergeResult extends LocalData {
  conflicts: ConflictRecord[]
  pulledCount: number
  pushCount: number
}

/**
 * 对四类实体整体合并。
 * 远端为 null 表示首次同步，全部以本地为准。
 */
export function mergeAll(
  local: LocalData,
  remote: RemoteSnapshot | null
): FullMergeResult {
  const empty: RemoteSnapshot = {
    schemaVersion: 1,
    deviceId: 'none',
    generatedAt: new Date(0).toISOString(),
    bookmarks: [],
    tags: [],
    tabGroups: [],
    tabGroupItems: [],
    widgets: [],
  }
  const r = remote ?? empty

  const bm = mergeEntity(local.bookmarks, r.bookmarks, 'bookmark', bookmarkEqual)
  const tg = mergeEntity(local.tags, r.tags, 'tag', tagEqual)
  const grp = mergeEntity(local.tabGroups, r.tabGroups, 'tabGroup', tabGroupEqual)
  const itm = mergeEntity(local.tabGroupItems, r.tabGroupItems, 'tabGroupItem', tabGroupItemEqual)
  // 小组件当普通实体合并：便签正文、待办清单都是用户内容，不能只留在本机
  const wdg = mergeEntity(
    local.widgets,
    r.widgets ?? [],
    'widget',
    widgetEqual
  )

  return {
    bookmarks: bm.merged,
    tags: tg.merged,
    tabGroups: grp.merged,
    tabGroupItems: itm.merged,
    widgets: wdg.merged,
    conflicts: [
      ...bm.conflicts,
      ...tg.conflicts,
      ...grp.conflicts,
      ...itm.conflicts,
      ...wdg.conflicts,
    ],
    pulledCount:
      bm.pulledCount + tg.pulledCount + grp.pulledCount + itm.pulledCount + wdg.pulledCount,
    pushCount:
      bm.toPush.length +
      tg.toPush.length +
      grp.toPush.length +
      itm.toPush.length +
      wdg.toPush.length,
  }
}

/** 清理超过保留期的墓碑，避免文件无限膨胀 */
export function purgeTombstones(data: LocalData, retentionDays = 30): LocalData {
  const cutoff = new Date(Date.now() - retentionDays * 86400_000).toISOString()
  const keep = <T extends Syncable>(arr: T[]) =>
    arr.filter((x) => !x.deletedAt || x.deletedAt > cutoff)

  return {
    bookmarks: keep(data.bookmarks),
    tags: keep(data.tags),
    tabGroups: keep(data.tabGroups),
    tabGroupItems: keep(data.tabGroupItems),
    widgets: keep(data.widgets),
  }
}
