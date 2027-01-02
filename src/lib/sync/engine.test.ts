/**
 * 同步引擎端到端测试
 *
 * 打的是 scripts/mock-webdav.mjs 起在本地的真 HTTP 服务器，
 * 不是 mock 掉 fetch —— 检查的是「设置、布局、组件、壁纸
 * 到底有没有真的写进远端文件、能不能读回来」。
 *
 * 服务器没起来时整组跳过，不阻塞常规 `pnpm test`。
 */

import { beforeEach, afterAll, describe, it, expect, vi } from 'vitest'
import { indexedDB, IDBKeyRange } from 'fake-indexeddb'
import type { RemoteSnapshot, SyncConfig } from '../types'

// Dexie 在 Node 下需要 IndexedDB 实现；同步会读写本地库
globalThis.indexedDB = indexedDB
globalThis.IDBKeyRange = IDBKeyRange

// db.ts 在模块顶层就 new Dexie() 了，必须在设好全局对象之后再导入
const { syncNow } = await import('./engine')
const { db } = await import('../db/db')
const { getAppearance, getGrid, saveAppearance } = await import('../settings')

const storage = new Map<string, unknown>()
vi.stubGlobal('chrome', {
  storage: { local: {
    get: async (key: string) => ({ [key]: structuredClone(storage.get(key)) }),
    set: async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) storage.set(key, structuredClone(value))
    },
  } },
})

async function clearDevice() {
  storage.clear()
  await Promise.all([db.widgets.clear(), db.wallpapers.clear(), db.migrations.clear()])
}

beforeEach(clearDevice)
afterAll(() => vi.unstubAllGlobals())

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
  serverUp = res.status === 401 && res.headers.get('www-authenticate') === 'Basic realm="dav"'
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
    autoSyncMinutes: 0,
  }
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

    const appearance = await getAppearance()
    expect(appearance.theme).toBe('dark')
  })

  it('恢复 Base64 壁纸、旧版便签内容和组件布局', async () => {
    const dir = `e2e-wall-${crypto.randomUUID()}`
    const id = 'wallpaper-test'
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZL8AAAAASUVORK5CYII='
    const note = { id: 'note-test', type: 'note', tone: 'dark', data: { text: '设备 A 的便签' } }
    const layout = { 'widget:note-test': { w: 2, h: 2, order: 1 } }

    storage.set('config.grid', { widgets: [note], layout })
    await db.wallpapers.put({ id, dataUrl, createdAt: new Date().toISOString() })
    await saveAppearance({ ...(await getAppearance()), wallpaper: { type: 'local', id } })

    const uploaded = await syncNow(cfg(dir), 'device-a')
    expect(uploaded.success, uploaded.error).toBe(true)
    const snapshot = (await readRemote(dir, 'bookmarks.json')) as RemoteSnapshot
    expect(snapshot.wallpaper).toBeUndefined()
    expect(snapshot.wallpaperFileId).toBe(id)
    const { getFile } = await import('../webdav/client')
    expect(await getFile(cfg(dir), `wallpapers/${id}.jpg`)).toBe(dataUrl)
    expect(snapshot.widgets).toEqual([expect.objectContaining(note)])
    expect(snapshot.layout).toEqual(layout)

    const fetches = vi.spyOn(globalThis, 'fetch')
    try {
      expect((await syncNow(cfg(dir), 'device-a')).success).toBe(true)
      expect(fetches.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
        [`${BASE}/${dir}/bookmarks.json`, 'GET'],
      ])

      fetches.mockClear()
      await saveAppearance({ ...(await getAppearance()), theme: 'dark' })
      expect((await syncNow(cfg(dir), 'device-a')).success).toBe(true)
      expect(fetches.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
        [`${BASE}/${dir}/bookmarks.json`, 'GET'],
        [`${BASE}/${dir}/bookmarks.json`, 'PUT'],
      ])
      expect(String(fetches.mock.calls[1]?.[1]?.body)).not.toContain(dataUrl)
    } finally {
      fetches.mockRestore()
    }

    await clearDevice()
    const restored = await syncNow(cfg(dir), 'device-b')
    expect(restored.success, restored.error).toBe(true)
    expect((await getAppearance()).wallpaper).toEqual({ type: 'local', id })
    expect((await db.wallpapers.get(id))?.dataUrl).toBe(dataUrl)
    expect(await getGrid()).toMatchObject({ widgets: [note], layout })
  })
  it('同一壁纸 ID 已保存时仍能从旧版文件补回图片', async () => {
    const dir = `e2e-legacy-wall-${crypto.randomUUID()}`
    const id = 'legacy-wallpaper'
    const dataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA=='
    const appearance = { ...(await getAppearance()), wallpaper: { type: 'local' as const, id } }
    const { ensureDir, putFile } = await import('../webdav/client')
    const config = cfg(dir)
    await saveAppearance(appearance)
    await ensureDir(config)
    await putFile(config, `wallpapers/${id}.jpg`, dataUrl)

    const result = await syncNow(config, 'device-b')
    expect(result.success, result.error).toBe(true)
    expect((await db.wallpapers.get(id))?.dataUrl).toBe(dataUrl)
    const snapshot = (await readRemote(dir, 'bookmarks.json')) as RemoteSnapshot
    expect(snapshot.wallpaperFileId).toBe(id)
  })

  it('从旧快照恢复内嵌壁纸并将图片迁移到独立文件', async () => {
    const dir = `e2e-embedded-wall-${crypto.randomUUID()}`
    const id = 'embedded-wallpaper'
    const dataUrl = 'data:image/png;base64,aGVsbG8='
    const config = cfg(dir)
    const { getFile, putFile } = await import('../webdav/client')
    const createdAt = new Date().toISOString()
    await putFile(config, 'bookmarks.json', JSON.stringify({
      schemaVersion: 2,
      prefs: [{ key: 'appearance.wallpaper', value: { type: 'local', id }, updatedAt: createdAt }],
      wallpaper: { id, dataUrl, createdAt },
    }))

    const result = await syncNow(config, 'device-b')
    expect(result.success, result.error).toBe(true)
    expect((await db.wallpapers.get(id))?.dataUrl).toBe(dataUrl)
    expect(await getFile(config, `wallpapers/${id}.jpg`)).toBe(dataUrl)
    const snapshot = (await readRemote(dir, 'bookmarks.json')) as RemoteSnapshot
    expect(snapshot.wallpaper).toBeUndefined()
    expect(snapshot.wallpaperFileId).toBe(id)
  })

})

describe.skipIf(!serverUp)('syncNow — 客户端备份加密', () => {
  it('只上传密文、同口令设备可恢复，口令缺失或错误时保留远端原文件', async () => {
    const config = { ...cfg(`e2e-encrypted-${crypto.randomUUID()}`), encryptionPassphrase: '测试备份口令供自动化使用' }
    const { getFile } = await import('../webdav/client')
    const { openBackupEncryption } = await import('./encryption')
    const id = 'encrypted-wallpaper'
    const dataUrl = 'data:image/png;base64,aGVsbG8='
    const note = { id: 'private-note', type: 'note', data: { text: '不在云端显示的便签' } }
    storage.set('config.grid', { widgets: [note], layout: {} })
    await db.wallpapers.put({ id, dataUrl, createdAt: new Date().toISOString() })
    await saveAppearance({ ...(await getAppearance()), wallpaper: { type: 'local', id } })

    const date = new Date().toISOString().slice(0, 10)
    const result = await syncNow(config, 'device-a', { writeHistory: true })
    expect(result.success, result.error).toBe(true)
    const snapshot = await getFile(config, 'bookmarks.json')
    const history = await getFile(config, `history/${date}.json`)
    expect(snapshot).toMatch(/^H2TAB-ENCRYPTED-1:/)
    expect(history).toMatch(/^H2TAB-ENCRYPTED-1:/)
    expect(history).not.toBe(snapshot)
    expect(snapshot).not.toContain(note.data.text)
    const encryption = await openBackupEncryption(config.encryptionPassphrase, snapshot!)
    const wallPath = `wallpapers/${id}.${encryption.assetNamespace}.enc`
    const wallpaper = await getFile(config, wallPath)
    expect(wallpaper).toMatch(/^H2TAB-ENCRYPTED-1:/)
    expect(wallpaper).not.toContain(dataUrl)
    expect(await getFile(config, `wallpapers/${id}.jpg`)).toBeNull()
    expect(await encryption.unseal(history!, 'snapshot')).toContain(note.data.text)

    await clearDevice()
    const missing = await syncNow({ ...config, encryptionPassphrase: '' }, 'device-b')
    expect(missing.success).toBe(false)
    expect(missing.error).toContain('请填写')
    const wrong = await syncNow({ ...config, encryptionPassphrase: '错误口令' }, 'device-b')
    expect(wrong.success).toBe(false)
    expect(wrong.error).toContain('无法解密')
    expect(await getFile(config, 'bookmarks.json')).toBe(snapshot)
    expect(await db.widgets.count()).toBe(0)

    const restored = await syncNow(config, 'device-b')
    expect(restored.success, restored.error).toBe(true)
    expect((await db.wallpapers.get(id))?.dataUrl).toBe(dataUrl)
    expect(await getGrid()).toMatchObject({ widgets: [note] })
    expect(await getFile(config, 'bookmarks.json')).toBe(snapshot)
  })

  it('启用加密时保留原目录的明文快照', async () => {
    const config = cfg(`e2e-plain-${crypto.randomUUID()}`)
    const { getFile } = await import('../webdav/client')
    const first = await syncNow(config, 'device-a')
    expect(first.success, first.error).toBe(true)
    const snapshot = await getFile(config, 'bookmarks.json')
    expect(snapshot).toMatch(/^\{/)

    const encrypted = await syncNow({ ...config, encryptionPassphrase: '单独的测试口令' }, 'device-a')
    expect(encrypted.success).toBe(false)
    expect(encrypted.error).toContain('新的远端目录')
    expect(await getFile(config, 'bookmarks.json')).toBe(snapshot)
  })
})
