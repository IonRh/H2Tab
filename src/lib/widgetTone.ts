import type { WidgetTone } from './types'

/**
 * 小组件的色调解析。
 *
 * 默认（auto）完全跟随设置里的「主题：浅色 / 深色」，
 * 所以在设置面板切主题，所有卡片一起变——这是最常用的需求。
 * 单个组件仍可以强制成浅/深色，用来对付某张特别花的壁纸。
 */
export interface ToneResolved {
  /** 卡片应该挂的材质 class */
  surface: string
  /** 主文字色 */
  text: string
  /** 次要文字色 */
  sub: string
  /** 分隔线色 */
  divider: string
  /**
   * 低对比度填充（进度条底、次要按钮底）。
   * 不能一律用 var(--muted)，否则在强制浅/深色时跟卡片底色撞成一个色。
   */
  fill: string
  /**
   * 是否按「有壁纸」渲染。
   * 部分组件（时钟、便签）只认这一个布尔值切换白色/主题色文字，
   * 所以深色底传 true、浅色底传 false。
   */
  onWallpaper: boolean
}

/**
 * @param own 组件自己声明的色调。undefined 或 'auto' 表示跟随主题设置
 * @param themeDark 设置里的主题当前是不是深色
 */
export function resolveTone(own: WidgetTone | undefined, themeDark: boolean): ToneResolved {
  const mode = own ?? 'auto'

  // auto 听主题；显式的 dark / light 则钉死，不受主题影响
  const dark = mode === 'dark' || (mode === 'auto' && themeDark)

  if (dark) {
    return {
      surface: 'widget-dark',
      text: 'rgba(255,255,255,0.95)',
      sub: 'rgba(255,255,255,0.58)',
      divider: 'rgba(255,255,255,0.14)',
      fill: 'rgba(255,255,255,0.16)',
      onWallpaper: true,
    }
  }

  return {
    surface: 'widget-light',
    text: 'rgba(20,22,28,0.94)',
    sub: 'rgba(20,22,28,0.55)',
    divider: 'rgba(20,22,28,0.12)',
    fill: 'rgba(20,22,28,0.1)',
    onWallpaper: false,
  }
}

/** 色调的中文名，编辑面板和右键菜单共用 */
export const TONE_LABELS: Record<WidgetTone, string> = {
  auto: '跟随主题',
  light: '浅色',
  dark: '深色',
}
