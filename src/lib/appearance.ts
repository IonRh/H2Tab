import { getAppearance, saveAppearance } from './settings'
import { touchAppearance } from './sync/prefs'
import type { AppearanceConfig } from './types'

/**
 * 外观设置的串行写入队列。
 *
 * 拖动滑块会连续触发保存；每次都先读回最新配置再合并补丁，
 * 避免前一次异步写入还没落盘时，后一次基于旧闭包把别的字段覆盖回去。
 */
let queue: Promise<unknown> = Promise.resolve()

export function patchAppearance(patch: Partial<AppearanceConfig>): Promise<AppearanceConfig> {
  const task = queue.then(async () => {
    const next = { ...(await getAppearance()), ...patch }
    await saveAppearance(next)
    /*
      同时记下这批字段的修改时间，供 WebDAV 同步比较。
      记录的是 patch 而不是整个 next：只有用户真正改动的字段
      才刷新时间戳，否则保存一次就会把所有字段都标记成「刚改过」，
      同步时会无谓地盖掉另一台设备上的改动。
    */
    await touchAppearance(patch as Record<string, unknown>)
    return next
  })
  queue = task.catch(() => undefined)
  return task
}
