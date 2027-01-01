/**
 * 同步串行队列测试
 *
 * 重点：多个入口同时触发同步时，任务必须一个接一个执行，不能交叉上传。
 */

import { describe, it, expect } from 'vitest'
import { enqueueSync } from './queue'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

describe('enqueueSync', () => {
  it('并发入队的任务按顺序执行，前一个结束前下一个不会开始', async () => {
    const gate = deferred()
    const events: string[] = []

    const a = enqueueSync(async () => {
      events.push('a-start')
      await gate.promise
      events.push('a-end')
      return 'a'
    })
    const b = enqueueSync(async () => {
      events.push('b-start')
      return 'b'
    })

    await tick()
    expect(events).toEqual(['a-start'])

    gate.resolve()
    expect(await a).toBe('a')
    expect(await b).toBe('b')
    expect(events).toEqual(['a-start', 'a-end', 'b-start'])
  })

  it('前一个任务失败不阻塞后续任务', async () => {
    await expect(
      enqueueSync(async () => {
        throw new Error('boom')
      })
    ).rejects.toThrow('boom')

    expect(await enqueueSync(async () => 'ok')).toBe('ok')
  })

  it('返回值原样透传', async () => {
    expect(await enqueueSync(async () => 42)).toBe(42)
  })
})
