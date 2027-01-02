/**
 * Service Worker
 *
 * 职责：
 *   1. 同步调度（修改后、手动、定时）
 *   2. 代理 WebDAV 请求——这一层必须在这里，页面里发会被 CORS 拦
 *   3. 代理 AI 请求，同上
 *   4. 右键菜单保存当前页
 *
 * MV3 的 SW 随时会被浏览器休眠，所以所有状态都落在 storage/IndexedDB，
 * 不在内存里存任何持久数据。
 */

import { syncNow } from '../lib/sync/engine'
import { enqueueSync } from '../lib/sync/queue'
import { LOCAL_SYNC_CHANGE, setLocalSyncHandler } from '../lib/sync/localChanges'
import { getSyncConfig, getAIConfig, getDeviceInfo, saveDeviceInfo } from '../lib/settings'
import { testConnection } from '../lib/webdav/client'
import type { WebDAVConfig } from '../lib/webdav/client'
import { suggestTags, ruleBasedTags, type PageContext } from '../lib/ai/tagger'
import { db, appendBookmark } from '../lib/db/db'
import type { Bookmark, SyncConfig } from '../lib/types'

const ALARM_SYNC = 'H2Tab-sync'
const ALARM_LOCAL_CHANGE = 'H2Tab-sync-local-change'
const LOCAL_SYNC_DELAY_MS = 2000
const MENU_SAVE = 'H2Tab-save-page'

// ---------------------------------------------------------------- 消息协议

type Message =
  | { type: 'SYNC_NOW' }
  | { type: typeof LOCAL_SYNC_CHANGE }
  | { type: 'TEST_WEBDAV'; config: WebDAVConfig }
  | { type: 'AI_TAGS'; page: PageContext }
  | { type: 'SAVE_BOOKMARK'; bookmark: Bookmark }
  | { type: 'GET_DEVICE' }
  | { type: 'SET_AUTO_SYNC'; minutes: number }

export interface MessageResponse<T = unknown> {
  ok: boolean
  data?: T
  error?: string
}

chrome.runtime.onMessage.addListener(
  (msg: Message, _sender, sendResponse: (r: MessageResponse) => void) => {
    // 返回 true 保持消息通道，等异步结果
    handleMessage(msg)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((e: Error) => sendResponse({ ok: false, error: e.message }))
    return true
  }
)

async function handleMessage(msg: Message): Promise<unknown> {
  switch (msg.type) {
    case 'SYNC_NOW':
      return runSync(true)

    case LOCAL_SYNC_CHANGE:
      return scheduleLocalSync()

    case 'TEST_WEBDAV':
      return testConnection(msg.config)

    case 'AI_TAGS':
      return runAiTags(msg.page)

    case 'SAVE_BOOKMARK':
      await db.bookmarks.put(msg.bookmark)
      return { saved: true }

    case 'GET_DEVICE':
      return getDeviceInfo()

    case 'SET_AUTO_SYNC':
      await scheduleAutoSync(msg.minutes)
      return { scheduled: msg.minutes }

    default: {
      // 穷尽性检查：新增消息类型时这里会报编译错误
      const _exhaustive: never = msg
      throw new Error(`未知消息类型：${JSON.stringify(_exhaustive)}`)
    }
  }
}

// ---------------------------------------------------------------- 同步

/**
 * 同步必须串行：popup 保存、右键菜单、定时 alarm 可能同时触发，
 * 并发上传会以不可预测的顺序写远端，旧快照可能最后落盘覆盖新数据。
 * 排队在后面的那次会重新读取本地库，等待期间新增的书签不会丢。
 */
function runSync(writeHistory = false) {
  return enqueueSync(() => doRunSync(writeHistory))
}

async function doRunSync(writeHistory = false) {
  const [config, device] = await Promise.all([getSyncConfig(), getDeviceInfo()])

  if (!config.enabled) {
    return { skipped: true, reason: '同步未启用' }
  }

  const result = await syncNow(config, device.deviceId, { writeHistory })

  await saveDeviceInfo({
    ...device,
    lastSyncAt: result.syncedAt,
    lastSyncStatus: result.success ? 'ok' : 'error',
    lastSyncError: result.error,
  })

  // 通知所有打开的页面刷新数据
  if (result.success) {
    chrome.runtime.sendMessage({ type: 'DATA_CHANGED' }).catch(() => {
      // 没有接收者时静默，属于正常情况
    })
  }

  return result
}

let localSyncTimer: ReturnType<typeof setTimeout> | undefined
let localSyncQueued = false

async function scheduleLocalSync() {
  if (localSyncTimer !== undefined || localSyncQueued) return
  const config = await getSyncConfig()
  if (!config.enabled || !config.serverUrl || !config.username || !config.password) return
  if (localSyncTimer !== undefined || localSyncQueued) return

  localSyncTimer = setTimeout(() => {
    void chrome.alarms.clear(ALARM_LOCAL_CHANGE).then(startLocalSync, startLocalSync)
  }, LOCAL_SYNC_DELAY_MS)
  // 后台被挂起时由 alarm 唤醒，继续处理这批本机改动。
  await chrome.alarms.create(ALARM_LOCAL_CHANGE, { delayInMinutes: 0.5 })
}

function startLocalSync() {
  clearTimeout(localSyncTimer)
  localSyncTimer = undefined
  if (localSyncQueued) return
  localSyncQueued = true
  void enqueueSync(() => {
    localSyncQueued = false
    return doRunSync()
  }).catch((e) => console.error('[H2Tab] 修改后同步失败', e))
}

setLocalSyncHandler(scheduleLocalSync)

async function scheduleAutoSync(minutes: number) {
  await chrome.alarms.clear(ALARM_SYNC)
  if (minutes > 0) {
    chrome.alarms.create(ALARM_SYNC, { periodInMinutes: minutes })
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_LOCAL_CHANGE) {
    startLocalSync()
  } else if (alarm.name === ALARM_SYNC) {
    runSync(false).catch((e) => console.error('[H2Tab] 自动同步失败', e))
  }
})

// ---------------------------------------------------------------- AI

async function runAiTags(page: PageContext) {
  const cfg = await getAIConfig()

  if (!cfg.enabled || !cfg.apiKey) {
    // AI 关闭时走规则打标签，保证功能永远可用
    return { tags: ruleBasedTags(page), source: 'rule' as const }
  }

  try {
    // 附带已有标签，让模型优先复用
    const existing = await db.tags.filter((t) => !t.deletedAt).toArray()
    const suggestion = await suggestTags(cfg, {
      ...page,
      existingTags: existing.map((t) => t.name),
    })
    return { ...suggestion, source: 'ai' as const }
  } catch (e) {
    // AI 失败不阻断保存，降级到规则
    return {
      tags: ruleBasedTags(page),
      source: 'rule' as const,
      warning: (e as Error).message,
    }
  }
}

// ---------------------------------------------------------------- 右键菜单

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll()
  chrome.contextMenus.create({
    id: MENU_SAVE,
    title: '保存到 H2Tab',
    contexts: ['page', 'link'],
  })

  // 恢复用户的自动同步设置
  const config: SyncConfig = await getSyncConfig()
  const [, pendingChange] = await Promise.all([
    chrome.alarms.clear('tabmark-sync'),
    chrome.alarms.clear('tabmark-sync-local-change'),
  ])
  await scheduleAutoSync(config.autoSyncMinutes)
  if (pendingChange) await scheduleLocalSync()
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_SAVE) return

  const url = info.linkUrl ?? tab?.url
  if (!url) return

  const now = new Date().toISOString()
  const title = info.linkUrl ? (info.selectionText ?? url) : (tab?.title ?? url)

  const result = (await runAiTags({ url, title })) as { tags?: string[] }

  const bookmark: Bookmark = {
    id: crypto.randomUUID(),
    url,
    title,
    tags: result.tags ?? [],
    isPinned: false,
    isArchived: false,
    clickCount: 0,
    createdAt: now,
    updatedAt: now,
  }

  await appendBookmark(bookmark)

  chrome.notifications.create({
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
    title: '已保存到 H2Tab',
    message: title.slice(0, 80),
  })

})
