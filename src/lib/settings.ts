import { loadWidgets, migrateWidgets } from './db/db'
import { notifyLocalSyncChange } from './sync/localChanges'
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
/**
 * 两种存储都没有时的内存兜底。
 *
 * Node（单元测试）里 chrome.storage 和 localStorage 都不存在。
 * 之前直接返回默认值、写入静默丢弃，表现是「设置保存成功但同步推出去
 * 永远是默认配置」——不报错，极难排查。用内存兜底保证单次运行内一致。
 */
const memoryStore = new Map<string, unknown>()

async function getOne<T>(key: string, fallback: T): Promise<T> {
  try {
    if (hasChromeStorage()) {
      const res = await chrome.storage.local.get(key)
      return { ...fallback, ...(res[key] ?? {}) } as T
    }

    if (typeof localStorage === 'undefined') {
      const mem = memoryStore.get(key)
      return { ...fallback, ...((mem as object) ?? {}) } as T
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
    if (typeof localStorage === 'undefined') {
      memoryStore.set(key, value)
      return
    }
    // 扩展外兜底，并广播一个自定义事件让同页的 hook 感知变化
    localStorage.setItem(key, JSON.stringify(value))
    window.dispatchEvent(new CustomEvent('tabmark:setting-changed', { detail: { key, value } }))
  } catch {
    memoryStore.set(key, value)
  }
}

export const getSyncConfig = () => getOne(KEYS.sync, DEFAULT_SYNC)
export const getAIConfig = () => getOne(KEYS.ai, DEFAULT_AI)
export const getAppearance = () => getOne(KEYS.appearance, DEFAULT_APPEARANCE)

export const saveSyncConfig = (cfg: SyncConfig) => setKey(KEYS.sync, cfg)
export const saveAIConfig = (cfg: AIConfig) => setKey(KEYS.ai, cfg)
export const applySyncedAppearance = (cfg: AppearanceConfig) => setKey(KEYS.appearance, cfg)

/**
 * 保存外观设置。
 *
 * 除写入本机配置外，还把每个字段的修改时间记到同步用的偏好表里。
 *
 * 放在这里而不是只在 patchAppearance 里做：saveAppearance 有多个调用方
 * （设置页整体保存、同步引擎把远端值写回本机、壁纸切换），
 * 只挂在一个入口上会漏掉其余路径——实测壁纸切换和同步回写都漏了，
 * 导致这些改动永远同步不出去。
 *
 * 逐字段比对内容，只有真正变了的字段才刷新时间戳，
 * 否则保存一次就把所有字段标成「刚改过」，同步时会无谓地盖掉别的设备。
 */
export const saveAppearance = async (cfg: AppearanceConfig): Promise<void> => {
  const prev = await getOne(KEYS.appearance, DEFAULT_APPEARANCE)
  await setKey(KEYS.appearance, cfg)

  // 只记录真正的差异；值相同就保留原有时间戳
  const changed: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(cfg)) {
    const old = (prev as unknown as Record<string, unknown>)[k]
    if (JSON.stringify(old) !== JSON.stringify(v)) changed[k] = v
  }
  if (Object.keys(changed).length) {
    // 动态导入：settings 被 background 引用，静态导入 prefs 会连带拖入同步栈
    const { touchAppearance } = await import('./sync/prefs')
    await touchAppearance(changed)
    notifyLocalSyncChange()
  }
}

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

export async function migrateGridWidgets(hasRemoteWidgets = false): Promise<void> {
  const stored = await getOne(KEYS.grid, {} as Partial<GridConfig>)
  await migrateWidgets(
    stored.widgets ?? (hasRemoteWidgets ? [] : DEFAULT_GRID.widgets),
    stored.widgets === undefined
  )
}

export async function getGrid(): Promise<GridConfig> {
  await migrateGridWidgets()
  const config = await getOne(KEYS.grid, DEFAULT_GRID)
  return { ...config, widgets: await loadWidgets() }
}

export const applySyncedGrid = (cfg: GridConfig) => setKey(KEYS.grid, { ...cfg, widgets: [] })

export async function saveGrid(cfg: GridConfig): Promise<void> {
  const previous = await getOne(KEYS.grid, DEFAULT_GRID)
  await applySyncedGrid(cfg)
  if (JSON.stringify(previous.layout) !== JSON.stringify(cfg.layout)) notifyLocalSyncChange()
}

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
