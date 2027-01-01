import { useEffect, useState } from 'react'
import { getAppearance } from '../settings'
import type { AppearanceConfig } from '../types'

/**
 * 主题挂载。
 * 三个页面（新标签页/弹窗/设置）都要调，所以抽成 hook。
 * 返回当前外观配置，设置改动后实时更新。
 */
export function useTheme(): AppearanceConfig | null {
  const [appearance, setAppearance] = useState<AppearanceConfig | null>(null)

  useEffect(() => {
    let alive = true

    getAppearance().then((cfg) => {
      if (!alive) return
      setAppearance(cfg)
    })

    // 用户在设置里改外观时，已打开的页面实时跟随
    const onChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string
    ) => {
      if (area !== 'local') return
      const next = changes['config.appearance']?.newValue as
        | AppearanceConfig
        | undefined
      if (next) setAppearance(next)
    }

    // 扩展环境：监听 chrome.storage 变化
    const supported = typeof chrome !== 'undefined' && chrome.storage?.onChanged
    if (supported) chrome.storage.onChanged.addListener(onChange)

    // 扩展外（vite dev 预览）：监听 settings 抛出的兜底事件
    const onFallback = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        key: string
        value: AppearanceConfig
      }
      if (detail?.key === 'config.appearance' && detail.value) {
        setAppearance(detail.value)
      }
    }
    window.addEventListener('tabmark:setting-changed', onFallback)

    return () => {
      alive = false
      if (supported) chrome.storage.onChanged.removeListener(onChange)
      window.removeEventListener('tabmark:setting-changed', onFallback)
    }
  }, [])

  // 只在主题本身变化时切换 class 和系统监听；
  // 调模糊、拖滑块等改动不会重复订阅 matchMedia。
  const theme = appearance?.theme
  useEffect(() => {
    if (!theme) return
    const root = document.documentElement

    if (theme === 'auto') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      const apply = () => root.classList.toggle('dark', mq.matches)
      apply()
      mq.addEventListener('change', apply)
      return () => mq.removeEventListener('change', apply)
    }

    root.classList.toggle('dark', theme === 'dark')
  }, [theme])

  return appearance
}

/**
 * 当前**实际生效**的深/浅色。
 *
 * 不能只看 appearance.theme：那是 'auto' 时还得问系统。而 useTheme 已经把
 * 结果落到 <html class="dark">，直接读它最准，也天然跟系统变化同步。
 * 用 MutationObserver 盯 class，主题一翻转所有依赖它的组件自动重算。
 */
export function useThemeDark(): boolean {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  )

  useEffect(() => {
    const root = document.documentElement
    const sync = () => setDark(root.classList.contains('dark'))
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  return dark
}
