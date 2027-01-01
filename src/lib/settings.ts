/**
 * 设置读写（chrome.storage.local）
 *
 * 配置量小且需要被 service worker 和各个页面共享，
 * 放 chrome.storage 比 IndexedDB 合适——它是唯一能被 SW 和页面同时可靠访问的存储。
 */

import type {
  SyncConfig,
  AIConfig,
  AppearanceConfig,
  DeviceInfo,
  WidgetState,
} from './types'
import type { LayoutMap } from './grid/layout'

const KEYS = {
  sync: 'config.sync',
  ai: 'config.ai',
  appearance: 'config.appearance',
  device: 'device.info',
  grid: 'config.grid',
} as const

export const DEFAULT_SYNC: SyncConfig = {
  enabled: false,
  serverUrl: '',
  username: '',
  password: '',
  remotePath: '/tabmark',
  autoSyncMinutes: 30,
}

export const DEFAULT_AI: AIConfig = {
  enabled: false,
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  minTags: 2,
  maxTags: 4,
}

export const DEFAULT_APPEARANCE: AppearanceConfig = {
  theme: 'auto',
  clockFormat: '24h',
  showClock: true,
  showGreeting: true,
  showLunarDate: true,
  showQuote: true,
  viewMode: 'grid',
  gridColumns: 0,
  iconSize: 'medium',
  iconBlur: 0,
  folderBlur: 0,
  // 28px / 62% 是原来写死在 .widget-dark/.widget-light 里的值，
  // 做成可调后默认值保持不变，升级用户看不出差别
  widgetBlur: 28,
  widgetOpacity: 62,
  // 100 = 实底。弹层里是表单和列表，默认不透明才读得清
  dialogOpacity: 100,
  wallpaper: { type: 'none' },
  wallpaperBlur: 0,
  wallpaperDim: 35,
  searchEngine: 'bing',
}

/** 是否运行在扩展环境里 */
const hasChromeStorage = () =>
  typeof chrome !== 'undefined' && !!chrome.storage?.local

/**
 * 读一项配置，缺失的字段用默认值补齐。
 *
 * 扩展里走 chrome.storage；扩展外（vite dev 预览）退回 localStorage，
 * 这样预览时的设置改动也能保存，不会一刷新就回到默认值。
 */
async function getOne<T>(key: string, fallback: T): Promise<T> {
  try {
    if (hasChromeStorage()) {
      const res = await chrome.storage.local.get(key)
      return { ...fallback, ...(res[key] ?? {}) } as T
    }

    const raw = localStorage.getItem(key)
    return raw ? ({ ...fallback, ...JSON.parse(raw) } as T) : fallback
  } catch {
    return fallback
  }
}

async function setKey(key: string, value: unknown): Promise<void> {
  try {
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [key]: value })
      return
    }
    // 扩展外兜底，并广播一个自定义事件让同页的 hook 感知变化
    localStorage.setItem(key, JSON.stringify(value))
    window.dispatchEvent(new CustomEvent('tabmark:setting-changed', { detail: { key, value } }))
  } catch {
    // 存储不可用，忽略
  }
}

export const getSyncConfig = () => getOne(KEYS.sync, DEFAULT_SYNC)
export const getAIConfig = () => getOne(KEYS.ai, DEFAULT_AI)
export const getAppearance = () => getOne(KEYS.appearance, DEFAULT_APPEARANCE)

export const saveSyncConfig = (cfg: SyncConfig) => setKey(KEYS.sync, cfg)
export const saveAIConfig = (cfg: AIConfig) => setKey(KEYS.ai, cfg)
export const saveAppearance = (cfg: AppearanceConfig) => setKey(KEYS.appearance, cfg)

/**
 * 网格的持久化结构。
 *
 * 不参与 WebDAV 同步：屏幕尺寸因人而异，把本机的网格布局同步过去
 * 只会让另一台机器上出现一堆错位的格子。书签内容同步就够了。
 */
export interface GridConfig {
  /** 小组件实例 */
  widgets: WidgetState[]
  /** tileId → 尺寸与顺序，tileId 形如 bm:xxx / folder:xxx / widget:xxx */
  layout: LayoutMap
  /** 整个网格的列数，0 表示按容器宽度自动 */
  columns: number
  /** 隐藏全部小组件（只留书签和文件夹） */
  hideWidgets: boolean
}

/**
 * 默认配置。
 *
 * 只默认放一个时钟——一上来就铺满小组件的话，新用户第一眼看到的是
 * 一堆数据面板，而不是自己的书签。其余的通过「添加」按需加。
 */
export const DEFAULT_GRID: GridConfig = {
  widgets: [{ id: 'w-clock', type: 'clock' }],
  layout: {},
  columns: 0,
  hideWidgets: false,
}

export const getGrid = () => getOne(KEYS.grid, DEFAULT_GRID)
export const saveGrid = (cfg: GridConfig) => setKey(KEYS.grid, cfg)

/**
 * 取本机设备 ID，没有就生成一个。
 * 每台设备装完扩展生成一次，之后固定不变——同步时靠它区分来源。
 */
export async function getDeviceInfo(): Promise<DeviceInfo> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return { deviceId: 'preview' }
    }
    const res = await chrome.storage.local.get(KEYS.device)
    const existing = res[KEYS.device] as DeviceInfo | undefined
    if (existing?.deviceId) return existing

    const info: DeviceInfo = { deviceId: crypto.randomUUID() }
    await setKey(KEYS.device, info)
    return info
  } catch {
    return { deviceId: 'preview' }
  }
}

export const saveDeviceInfo = (info: DeviceInfo) => setKey(KEYS.device, info)
