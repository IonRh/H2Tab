import { getAppearance, saveAppearance } from './settings'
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
    return next
  })
  queue = task.catch(() => undefined)
  return task
}
