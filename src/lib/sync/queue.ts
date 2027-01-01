/**
 * 串行任务队列。
 *
 * 同步有多个触发入口（popup 保存、右键菜单、定时 alarm、设置页），
 * 并发执行时两个同步会各自「读远端 → 合并 → 写远端」，
 * 先完成的可能被后完成但基于旧数据的同步覆盖。
 * 这里保证同一时刻只有一个同步在跑；排在其后的那次会重新读库，
 * 等待期间新增的数据不会丢。
 */
let tail: Promise<unknown> = Promise.resolve()

/** 把 task 追加到队列末尾；返回值和错误原样透传给调用方 */
export function enqueueSync<T>(task: () => Promise<T>): Promise<T> {
  // 前一个任务无论成败都不阻塞后续任务，但下一个必须等它结束
  const result = tail.then(task, task)
  tail = result.then(
    () => undefined,
    () => undefined
  )
  return result
}
