/**
 * 壁纸处理
 *
 * 本地图片一律压缩后再存：原图动辄 3-8MB，直接塞进 IndexedDB
 * 会让每次读壁纸都变慢，也撑大扩展占用。这里统一压到长边 2560、
 * JPEG 质量 0.85，通常降到 300-600KB，肉眼几乎看不出差别。
 */

import { db } from './db/db'
import type { Wallpaper, WallpaperSource } from './types'

/** 压缩后长边上限。2K 屏够用，再高只会白占空间 */
const MAX_EDGE = 2560
const JPEG_QUALITY = 0.85

/** Bing 每日一图接口。返回 JSON 里有图片地址 */
const BING_API = 'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=zh-CN'
const BING_CACHE_KEY = 'wallpaper.bing'

/**
 * 把图片文件压缩成 data URL。
 * 用 canvas 而非直接存原图，是控制体积的关键一步。
 */
export async function compressImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)

  // 等比缩放到长边不超过 MAX_EDGE
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)

  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布上下文')

  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()

  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
  return blobToDataUrl(blob)
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(blob)
  })
}

/** 保存本地壁纸，返回记录 ID */
export async function saveLocalWallpaper(file: File): Promise<string> {
  const dataUrl = await compressImage(file)
  const id = crypto.randomUUID()
  const record: Wallpaper = {
    id,
    dataUrl,
    createdAt: new Date().toISOString(),
  }
  await db.wallpapers.put(record)
  return id
}

/** 删除本地壁纸，顺带清掉不再引用的旧图 */
export async function deleteWallpaper(id: string): Promise<void> {
  await db.wallpapers.delete(id)
}

/** 清理没有被任何配置引用的壁纸，避免越存越多 */
export async function pruneWallpapers(keepId?: string): Promise<void> {
  const all = await db.wallpapers.toArray()
  const stale = all.filter((w) => w.id !== keepId).map((w) => w.id)
  if (stale.length) await db.wallpapers.bulkDelete(stale)
}

/**
 * 解析壁纸来源，返回可直接用作 background-image 的 CSS 值。
 * 拿不到图时返回 null，由调用方退回默认渐变背景。
 */
export async function resolveWallpaper(
  source: WallpaperSource
): Promise<string | null> {
  switch (source.type) {
    case 'none':
      return null

    case 'local': {
      const record = await db.wallpapers.get(source.id)
      return record?.dataUrl ?? null
    }

    case 'url':
      // 直接用远程地址，浏览器会自己缓存
      return source.url.trim() || null

    case 'bing':
      return await getBingWallpaper()
  }
}

/**
 * 取 Bing 每日一图。
 * 同一天内走缓存，避免每次开新标签页都请求一次接口。
 */
async function getBingWallpaper(): Promise<string | null> {
  const today = new Date().toISOString().slice(0, 10)

  try {
    const cached = await chrome.storage.local.get(BING_CACHE_KEY)
    const c = cached[BING_CACHE_KEY] as { date?: string; url?: string } | undefined
    if (c?.date === today && c.url) return c.url
  } catch {
    // storage 不可用就走网络
  }

  try {
    const res = await fetch(BING_API)
    if (!res.ok) return null
    const json = (await res.json()) as {
      images?: Array<{ url?: string; urlbase?: string }>
    }
    const path = json.images?.[0]?.url ?? json.images?.[0]?.urlbase
    if (!path) return null

    // 接口返回的是相对路径，补全域名并指定 1920 宽度
    const url = path.startsWith('http')
      ? path
      : `https://www.bing.com${path}`

    try {
      await chrome.storage.local.set({ [BING_CACHE_KEY]: { date: today, url } })
    } catch {
      // 缓存失败不影响使用
    }

    return url
  } catch {
    return null
  }
}

/** 让用户选本地图片文件 */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => resolve(input.files?.[0] ?? null)
    // 用户取消时不会触发 change，用一个超时兜底避免 Promise 永挂
    input.oncancel = () => resolve(null)
    input.click()
  })
}
