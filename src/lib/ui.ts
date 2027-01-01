/**
 * 跨页面共用的小工具：消息发送、favicon、时间格式化
 */

import type { MessageResponse } from '../background/index'

/** 向 service worker 发消息并解包结果，失败时抛出可读错误 */
export async function sendMessage<T>(msg: unknown): Promise<T> {
  const res = (await chrome.runtime.sendMessage(msg)) as MessageResponse<T> | undefined
  if (!res) throw new Error('后台无响应，请重载扩展')
  if (!res.ok) throw new Error(res.error ?? '未知错误')
  return res.data as T
}

/** 用扩展的 Chrome 图标缓存，不向网站或第三方发送图标请求。 */
export function faviconUrl(pageUrl: string, size = 64): string {
  try {
    const page = new URL(pageUrl)
    if (!['https:', 'http:'].includes(page.protocol) || typeof chrome === 'undefined' || !chrome.runtime?.id) return ''
    const url = new URL(chrome.runtime.getURL('/_favicon/'))
    url.searchParams.set('pageUrl', page.href)
    url.searchParams.set('size', String(size))
    return url.href
  } catch {
    return ''
  }
}

/** 从 URL 推断一个用于卡片占位的首字母 */
export function siteInitial(pageUrl: string): string {
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./, '')
    return host.charAt(0).toUpperCase()
  } catch {
    return '?'
  }
}

/** 相对时间：刚刚 / 5 分钟前 / 昨天 / 3 天前 / 2026-01-01 */
export function relativeTime(iso?: string): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''

  const diff = Date.now() - t
  const min = Math.floor(diff / 60_000)

  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`

  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`

  const day = Math.floor(hour / 24)
  if (day === 1) return '昨天'
  if (day < 30) return `${day} 天前`

  return iso.slice(0, 10)
}

/** 生成新的书签对象，自动填好时间戳 */
export function newBookmark(partial: {
  url: string
  title: string
  tags?: string[]
  description?: string
  favicon?: string
  groupId?: string
  position?: number
}) {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    url: partial.url,
    title: partial.title,
    description: partial.description,
    tags: partial.tags ?? [],
    favicon: partial.favicon,
    groupId: partial.groupId,
    position: partial.position,
    isPinned: false,
    isArchived: false,
    clickCount: 0,
    createdAt: now,
    updatedAt: now,
  }
}
