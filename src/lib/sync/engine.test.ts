/**
 * 同步引擎端到端测试
 *
 * 打的是 scripts/mock-webdav.mjs 起在本地的真 HTTP 服务器，
 * 不是 mock 掉 fetch —— 检查的是「设置、布局、组件、壁纸
 * 到底有没有真的写进远端文件、能不能读回来」。
 *
 * 服务器没起来时整组跳过，不阻塞常规 `pnpm test`。
 */

import { describe, it, expect } from 'vitest'
import { indexedDB, IDBKeyRange } from 'fake-indexeddb'
import type { SyncConfig } from '../types'

// Dexie 在 Node 下需要 IndexedDB 实现；同步会读写本地库
globalThis.indexedDB = indexedDB
globalThis.IDBKeyRange = IDBKeyRange

// db.ts 在模块顶层就 new Dexie() 了，必须在设好全局对象之后再导入
const { syncNow } = await import('./engine')

const BASE = process.env.DAV_URL ?? 'http://127.0.0.1:8532'

/*
  服务器可用性要在模块顶层同步判断完，不能用 beforeAll：
  describe.skipIf 在收集阶段就求值了，那时 beforeAll 还没跑，
  拿到的一直是初始值 false，整组会被静默跳过。
  这里用顶层 await 先探一次。
*/
let serverUp = false
try {
  const res = await fetch(`${BASE}/probe.txt`, { method: 'PROPFIND' })
  // 401 说明服务器在（只是没带认证）
  serverUp = res.status > 0
} catch {
  serverUp = false
}

function cfg(dir: string): SyncConfig {
  return {
    enabled: true,
    // serverUrl 只到主机名，目录由 remotePath 拼
    serverUrl: BASE,
    username: 'test',
    password: 'test',
    remotePath: `/${dir}`,
    autoSync: 'off',
  } as unknown as SyncConfig
}

/** 直接读远端文件，验证真的写进去了 */
async function readRemote(dir: string, file: string): Promise<unknown> {
  const auth = 'Basic ' + btoa('test:test')
  const res = await fetch(`${BASE}/${dir}/${file}`, { headers: { Authorization: auth } })
  if (!res.ok) return null
  return JSON.parse(await res.text())
}

describe.skipIf(!serverUp)('syncNow — 端到端', () => {
  it('把设置、布局、组件一起推到远端', async () => {
    const dir = `e2e-${Date.now()}`
    const r = await syncNow(cfg(dir), 'device-a', { writeHistory: false })

    expect(r.success, `err=${r.error}`).toBe(true)

    const snap = (await readRemote(dir, 'bookmarks.json')) as Record<string, unknown>
    expect(snap).not.toBeNull()
    // v2 快照必须带这三个字段
    expect(snap.schemaVersion).toBe(2)
    expect(Array.isArray(snap.prefs)).toBe(true)
    expect(snap.layout).toBeDefined()
    expect(Array.isArray(snap.widgets)).toBe(true)
  })

  it('远端快照里的 prefs 是逐字段条目，不是一个整对象', async () => {
    const dir = `e2e-prefs-${Date.now()}`
    const rr = await syncNow(cfg(dir), 'device-a')
    expect(rr.success, `err=${rr.error}`).toBe(true)

    const snap = (await readRemote(dir, 'bookmarks.json')) as {
      prefs: Array<{ key: string; value: unknown; updatedAt: string }>
    }

    // 每个字段一条，且带自己的时间戳
    expect(snap.prefs.length).toBeGreaterThan(0)
    for (const p of snap.prefs) {
      expect(typeof p.key).toBe('string')
      expect(p.key.startsWith('appearance.')).toBe(true)
      expect(typeof p.updatedAt).toBe('string')
    }
    // 主题和时钟格式是两条独立记录，不是同一个大对象
    const keys = snap.prefs.map((p) => p.key)
    expect(keys).toContain('appearance.theme')
    expect(keys).toContain('appearance.clockFormat')
  })
})

describe.skipIf(!serverUp)('syncNow — 双向与壁纸', () => {
  it('远端改过的字段能拉回本机设置', async () => {
    const dir = `e2e-pull-${Date.now()}`
    const auth = 'Basic ' + btoa('test:test')

    // 先正常推一次，拿到一份完整快照
    const first = await syncNow(cfg(dir), 'device-a')
    expect(first.success, `err=${first.error}`).toBe(true)

    // 手工把远端主题改成 dark，模拟另一台设备的改动
    const snapUrl = `${BASE}/${dir}/bookmarks.json`
    const snap = (await (await fetch(snapUrl, { headers: { Authorization: auth } })).json()) as {
      prefs: Array<{ key: string; value: unknown; updatedAt: string }>
    }
    const theme = snap.prefs.find((p) => p.key === 'appearance.theme')
    expect(theme).toBeDefined()
    theme!.value = 'dark'
    // 时间必须比本机记录新，否则合并时本机赢
    theme!.updatedAt = new Date(Date.now() + 60_000).toISOString()

    await fetch(snapUrl, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(snap),
    })

    // 再同步一次，本机设置应该变成 dark
    const second = await syncNow(cfg(dir), 'device-a')
    expect(second.success, `err=${second.error}`).toBe(true)

    const { getAppearance } = await import('../settings')
    const appearance = await getAppearance()
    expect(appearance.theme).toBe('dark')
  })

  it('本地壁纸图片推到远端独立文件，不塞进主快照', async () => {
    const dir = `e2e-wall-${Date.now()}`
    const auth = 'Basic ' + btoa('test:test')

    const { db } = await import('../db/db')
    const { saveAppearance, getAppearance } = await import('../settings')

    const id = `wp-${Date.now()}`
    // 一个极小的合法 data URL，够验证搬运链路
    const dataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA=='
    await db.wallpapers.put({ id, dataUrl, createdAt: new Date().toISOString() })
    await saveAppearance({ ...(await getAppearance()), wallpaper: { type: 'local', id } })

    const r = await syncNow(cfg(dir), 'device-a')
    expect(r.success, `err=${r.error}`).toBe(true)

    // 主快照里只有引用，没有图片本体
    const snap = (await readRemote(dir, 'bookmarks.json')) as {
      prefs: Array<{ key: string; value: { type?: string; id?: string } }>
    }
    const w = snap.prefs.find((p) => p.key === 'appearance.wallpaper')
    expect(w?.value).toEqual({ type: 'local', id })
    expect(JSON.stringify(snap)).not.toContain('base64')

    // 图片本体在独立文件里
    const imgRes = await fetch(`${BASE}/${dir}/wallpapers/${id}.jpg`, {
      headers: { Authorization: auth },
    })
    expect(imgRes.status).toBe(200)
    expect(await imgRes.text()).toBe(dataUrl)
  })
})
