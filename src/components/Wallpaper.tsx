import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import { resolveWallpaper } from '../lib/wallpaper'
import type { WallpaperSource } from '../lib/types'

interface Props {
  source: WallpaperSource
  /** 壁纸模糊强度 0-30px，只作用于壁纸图像层 */
  blur?: number
  /** 暗化强度 0-100，保证前景文字在任何图上都能读清 */
  dim: number
}

/**
 * 全屏壁纸背景层。
 * 固定在最底下，内容层叠在上面。
 */
export function Wallpaper({ source, blur = 0, dim }: Props) {
  const [url, setUrl] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    setReady(false)

    if (source.type === 'local') {
      const subscription = liveQuery(() => resolveWallpaper(source)).subscribe({
        next: (resolved) => {
          setUrl(resolved)
          setReady(true)
        },
        error: () => {
          setUrl(null)
          setReady(true)
        },
      })
      return () => subscription.unsubscribe()
    }

    resolveWallpaper(source)
      .then((resolved) => {
        if (!alive) return
        setUrl(resolved)
        setReady(true)
      })
      .catch(() => {
        if (!alive) return
        setUrl(null)
        setReady(true)
      })

    return () => {
      alive = false
    }
    // source 是对象，用序列化后的值做依赖，避免每次渲染都重跑。
    // 拖动模糊滑块只改 blur，不会触发这里重新拉取壁纸。
  }, [JSON.stringify(source)])

  // 没有图就完全交给页面自身的渐变背景
  if (!url) return null

  // 模糊会把图像边缘拉出一圈透明，向外扩一圈再裁掉，避免四周露白
  const clampedBlur = Math.min(30, Math.max(0, blur))
  const bleed = clampedBlur > 0 ? Math.ceil(clampedBlur * 2.5) : 0

  return (
    <div
      className="fixed inset-0 -z-10 overflow-hidden transition-opacity duration-500"
      style={{ opacity: ready ? 1 : 0 }}
      aria-hidden
    >
      <div
        data-wallpaper-image
        className="absolute bg-cover bg-center bg-no-repeat"
        style={{
          inset: `-${bleed}px`,
          backgroundImage: `url("${url}")`,
          filter: clampedBlur > 0 ? `blur(${clampedBlur}px)` : undefined,
        }}
      />
      {/* 暗化层：图太亮时白字看不清，这一层是必需的 */}
      <div
        className="absolute inset-0"
        style={{ background: `rgba(0,0,0,${Math.min(100, Math.max(0, dim)) / 100})` }}
      />
      {/* 顶部和底部再压一层渐变，让时钟和 dock 区域更稳 */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(to bottom, rgba(0,0,0,0.35) 0%, transparent 30%, transparent 70%, rgba(0,0,0,0.4) 100%)',
        }}
      />
    </div>
  )
}
