/**
 * 核心数据模型
 *
 * 设计要点：所有实体都带 `updatedAt` 和 `deletedAt`（软删除）。
 * 同步引擎靠 updatedAt 判断谁更新，靠 deletedAt 做墓碑同步——
 * 否则 A 端删除的书签会在 B 端同步时"复活"。
 */

/** 书签 */
export interface Bookmark {
  /** 稳定唯一 ID（nanoid/uuid），跨设备一致 */
  id: string
  url: string
  title: string
  description?: string
  /** 标签名数组，直接用名字而非 ID，简化跨端合并 */
  tags: string[]
  favicon?: string
  /** 所属分组 ID，undefined 表示未分组 */
  groupId?: string
  isPinned: boolean
  isArchived: boolean
  clickCount: number
  lastClickedAt?: string
  /**
   * 网格里的排列顺序。数字越小越靠前；缺省时按创建时间排。
   * 用「稀疏整数」而不是 0,1,2… ：拖拽时只改一项的 position 就够，
   * 不必整批重排，避免一次拖拽把所有书签的 updatedAt 都刷新、
   * 进而让同步误判为大面积变更。
   */
  position?: number
  createdAt: string
  updatedAt: string
  /** 软删除时间戳；非空即已删除 */
  deletedAt?: string
}

/** 标签 */
export interface Tag {
  /** 用标签名本身作为 ID，天然去重 */
  id: string
  name: string
  color?: string
  clickCount: number
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

/** 标签页组（一次性收纳的一组页面） */
export interface TabGroup {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

/** 分组内的单个页面条目 */
export interface TabGroupItem {
  id: string
  groupId: string
  title: string
  url: string
  favicon?: string
  position: number
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

/**
 * WebDAV 上的完整数据快照格式。
 * 主 JSON 保存同步数据，可引用同目录下的壁纸资源。
 */
export interface RemoteSnapshot {
  /** 格式版本，用于将来迁移 */
  schemaVersion: number
  /** 生成此快照的设备 ID */
  deviceId: string
  /** 生成时间 */
  generatedAt: string
  bookmarks: Bookmark[]
  tags: Tag[]
  tabGroups: TabGroup[]
  tabGroupItems: TabGroupItem[]
  /**
   * 跨设备共享的偏好项（v2 起）。
   *
   * 存成实体数组而不是单个对象，是为了能复用逐条合并逻辑：
   * 每项有 id / updatedAt，两侧时间不同取较新者，多设备同时改
   * 不同项时不会互相覆盖。
   */
  prefs?: SyncPref[]
  /** 兼容旧快照内嵌的 Base64 壁纸 */
  wallpaper?: Wallpaper
  /** 已单独上传的壁纸 ID，图片仍以 Base64 保存 */
  wallpaperFileId?: string
  /** 小组件实例（含便签正文、待办清单等内容），逐条按 updatedAt 合并 */
  widgets?: SyncWidget[]
  /**
   * 网格布局（v2 起）。与 prefs 分开是因为合并规则不同——
   * 布局只补本机缺的项，不覆盖本机已有顺序（见 sync/layoutMerge.ts）。
   */
  layout?: LayoutMap
}

/** 单个网格项的尺寸与顺序 */
export interface TileLayout {
  /** span 列数，1-4 */
  w: number
  /** span 行数，1-4 */
  h: number
  /** 网格中的顺序，越小越靠前 */
  order: number
}

/** tileId → 布局 */
export type LayoutMap = Record<string, TileLayout>

/**
 * 一条可同步的偏好项。
 *
 * 用「一条一项」而不是「一个巨大的 appearance 对象」的原因：
 * 整对象同步时，A 设备改了主题、B 设备改了模糊度，后同步的一方
 * 会把对方的改动整个盖掉。拆成一条一项后各自比较 updatedAt。
 */
export interface SyncPref {
  /** 形如 'appearance.theme' / 'appearance.wallpaperDim' */
  key: string
  value: unknown
  updatedAt: string
}

/** 当前快照格式版本 */
export const SCHEMA_VERSION = 2

/** 同步配置（存在 chrome.storage.local） */
export interface SyncConfig {
  enabled: boolean
  /** WebDAV 服务器地址，如 https://dav.jianguoyun.com/dav */
  serverUrl: string
  username: string
  /** 应用专用密码（坚果云要求，非登录密码） */
  password: string
  /** 远端目录，如 /H2Tab */
  /** 本机保存的备份加密口令，配置后在上传前加密。 */
  encryptionPassphrase?: string
  remotePath: string
  /** 自动同步间隔（分钟），0 表示关闭 */
  autoSyncMinutes: number
}

/** AI 配置 */
export interface AIConfig {
  enabled: boolean
  /** 兼容 OpenAI 协议的 base URL */
  baseUrl: string
  apiKey: string
  model: string
  /** 生成标签的数量范围 */
  minTags: number
  maxTags: number
}

/** 壁纸来源 */
export type WallpaperSource =
  /** 本地图片，存在 IndexedDB，key 为 wallpaper 表里的 id */
  | { type: 'local'; id: string }
  /** 远程图片地址 */
  | { type: 'url'; url: string }
  /** Bing 每日一图 */
  | { type: 'bing' }
  /** 纯渐变，不用图片 */
  | { type: 'none' }

/** 外观配置 */
export interface AppearanceConfig {
  theme: 'light' | 'dark' | 'auto'
  /** 新标签页时钟格式 */
  clockFormat: '12h' | '24h'
  showClock: boolean
  /** 时钟上方的时间段问候语，如「晚上好」 */
  showGreeting: boolean
  /** 时钟下方的农历日期 */
  showLunarDate: boolean
  /** 每日一言（古诗文） */
  showQuote: boolean
  /** 书签视图：图标网格 / 卡片 / 列表 / 极简 */
  viewMode: 'grid' | 'card' | 'list' | 'minimal'
  /** 图标网格每行个数，0 表示自动 */
  gridColumns: number
  /** 网格中书签和文件夹的图标尺寸 */
  iconSize: 'small' | 'medium' | 'large'
  /** 图标背景磨砂强度（px），模糊的是图标背后的内容，0 表示关闭 */
  iconBlur: number
  /** 文件夹磁贴背景磨砂强度（px），与图标分开设置，0 表示关闭 */
  folderBlur: number
  /**
   * 小组件卡片背板的模糊强度（px）。
   *
   * 0 表示完全不模糊，卡片变成纯色块；调高会把卡片背后的壁纸/图标糊开，
   * 卡片更像一块玻璃。跟图标的 iconBlur / folderBlur 分开，
   * 因为组件的面积大得多，同样的数值观感差别很大。
   */
  widgetBlur: number
  /**
   * 小组件卡片背板的不透明度 0-100。
   *
   * 越低越透（能看见背后的壁纸），越高越像实心卡片。
   * 和 widgetBlur 配合：透明度低+模糊高 = 玻璃感，
   * 透明度高 = 实心块，适合背景很花的场景。
   */
  widgetOpacity: number
  /**
   * 弹层卡片（文件夹、书签管理、添加组件）的不透明度 0-100。
   *
   * 默认 100 = 完全实底。这类弹层里全是要读要点的内容，
   * 半透明会让背后的图标透进来跟文字糊在一起，所以默认不透明。
   * 想要通透感就往下调——调低时会自动补一层模糊，
   * 否则背后没被糊开的内容会直接把字压住。
   */
  dialogOpacity: number
  wallpaper: WallpaperSource
  /** 壁纸模糊强度（px），只作用于壁纸图像层，0 表示清晰 */
  wallpaperBlur: number
  /** 壁纸上的暗化遮罩强度 0-100，保证文字可读 */
  wallpaperDim: number
  /** 搜索框使用的引擎 */
  searchEngine: SearchEngine
  customSearchEngines?: CustomSearchEngine[]
}

/** 搜索服务 */
export type BuiltinSearchEngine = 'google' | 'bing' | 'baidu' | 'duckduckgo'
export type SearchEngine = BuiltinSearchEngine | `custom:${string}`

export interface CustomSearchEngine {
  id: `custom:${string}`
  name: string
  urlTemplate: string
}

/** 壁纸记录（local 类型的图存在 IndexedDB） */
export interface Wallpaper {
  id: string
  /** data URL 或 Blob 的 key，这里直接存 data URL 便于随取随用 */
  dataUrl: string
  createdAt: string
}

/* ---------------------------------------------------------------- 小组件 */

/** 小组件类型 */
export type WidgetType =
  /* ---- H2Tab 特有：基于你自己的书签数据 ---- */
  /** 最近访问的书签 */
  | 'recent'
  /** 最常访问的书签 */
  | 'top'
  /** 书签库统计 */
  | 'stats'
  /** 同步状态 */
  | 'sync'
  /** 浏览器新书签：一键收进 H2Tab */
  | 'capture'
  /* ---- 纯本地工具，不需要网络 ---- */
  /** 大时钟 + 日期 */
  | 'clock'
  /** 月历，可翻月 */
  | 'calendar'
  /** 倒数日 */
  | 'countdown'
  /** 下班倒计时 */
  | 'offwork'
  /** 番茄钟 */
  | 'pomodoro'
  /** 正计时 / 倒计时秒表 */
  | 'timer'
  /** 便签，本地保存 */
  | 'note'
  /** 待办清单 */
  | 'todo'
  /** 习惯打卡 */
  | 'habit'
  /** 世界时钟 */
  | 'worldclock'
  /** 每日格言 */
  | 'record'
  | 'text'
  | 'quote'

/**
 * 小组件的表面色调。
 *
 * `auto` 跟随当前背景：有壁纸用白玻璃，没壁纸用浅色卡片。
 * 壁纸花哨时字常常读不清，所以允许强制成 light / dark 钉死，
 * 不再随壁纸变化。
 */
export type WidgetTone = 'auto' | 'light' | 'dark'

/**
 * 小组件实例。
 *
 * 位置和尺寸不在这里——统一由网格布局表（lib/grid/layout.ts）管，
 * 因为小组件和书签、文件夹混排在同一个网格里，各自记一套坐标会打架。
 * 这里只存「这是个什么组件」和「它自己的数据」。
 */
export interface WidgetState {
  id: string
  type: WidgetType
  /** 折叠成小卡片，只留标题 */
  collapsed?: boolean
  /** 卡片表面色调，缺省按 auto 处理 */
  tone?: WidgetTone
  /** 各类型自己的数据，如倒数日的标题与目标日期、便签正文、待办清单 */
  data?: Record<string, unknown>
}

/**
 * 落库（并参与同步）的小组件。
 *
 * 跟 WidgetState 的差别只有 updatedAt：WidgetState 是给 UI 用的视图模型，
 * 不带时间戳；存进 IndexedDB 和推到远端时需要它来做逐条合并。
 */
export interface SyncWidget extends WidgetState {
  updatedAt: string
  /** 软删除标记，参与合并，让删除能正确传播 */
  deletedAt?: string
}

/** 本机设备信息 */
export interface DeviceInfo {
  /** 本机安装时生成的稳定 ID */
  deviceId: string
  /** 最近一次成功同步时间 */
  lastSyncAt?: string
  /** 最近一次同步结果 */
  lastSyncStatus?: 'ok' | 'error' | 'conflict'
  lastSyncError?: string
}

/** 合并冲突记录，供 UI 展示 */
export interface ConflictRecord {
  entityType: 'bookmark' | 'tag' | 'tabGroup' | 'tabGroupItem' | 'widget'
  id: string
  localUpdatedAt: string
  remoteUpdatedAt: string
  /** 采用哪一侧 */
  resolution: 'local' | 'remote' | 'merged'
}

export interface SyncResult {
  success: boolean
  /** 本地推送到远端的变更数 */
  pushed: number
  /** 从远端拉取到本地的变更数 */
  pulled: number
  conflicts: ConflictRecord[]
  error?: string
  syncedAt: string
}
