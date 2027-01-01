import { useEffect, useState } from 'react'
import { lunarText, ganzhiText } from '../lib/lunar'
import { dailyQuote, greeting } from '../lib/quote'
import type { AppearanceConfig } from '../lib/types'

interface Props {
  config: AppearanceConfig
  /** 有壁纸时用白字 + 阴影，没有壁纸时跟随主题色 */
  onWallpaper: boolean
}

/**
 * 顶部信息区：问候语 + 大时钟 + 公历/农历 + 每日一言。
 * 这是新标签页的视觉锚点，排版层级要拉开。
 */
export function Greeting({ config, onWallpaper }: Props) {
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const h24 = now.getHours()
  const hours =
    config.clockFormat === '24h' ? String(h24).padStart(2, '0') : String(h24 % 12 || 12)
  const minutes = String(now.getMinutes()).padStart(2, '0')
  const seconds = String(now.getSeconds()).padStart(2, '0')
  const ampm = h24 < 12 ? '上午' : '下午'

  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const dateText = `${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}`

  // 有壁纸时统一用白色系，加阴影提升可读性
  const strong = onWallpaper ? '#fff' : 'var(--foreground)'
  const weak = onWallpaper ? 'rgba(255,255,255,0.82)' : 'var(--muted-foreground)'
  const faint = onWallpaper ? 'rgba(255,255,255,0.6)' : 'var(--muted-foreground)'
  const shadow = onWallpaper ? '0 2px 12px rgba(0,0,0,0.45)' : 'none'

  const quote = dailyQuote(now)

  return (
    <div className="text-center select-none" style={{ textShadow: shadow }}>
      {config.showGreeting && (
        <p className="text-base mb-1" style={{ color: weak }}>
          {greeting(now)}
        </p>
      )}

      {config.showClock && (
        <div className="flex items-baseline justify-center gap-2">
          <span
            className="text-[clamp(2rem,10vw,76px)] font-extralight leading-none tabular-nums tracking-tight"
            style={{ color: strong }}
          >
            {hours}:{minutes}:{seconds}
          </span>
          {config.clockFormat === '12h' && (
            <span className="shrink-0 text-sm sm:text-lg" style={{ color: weak }}>
              {ampm}
            </span>
          )}
        </div>
      )}

      <div className="mt-2 flex items-center justify-center gap-2 text-sm" style={{ color: weak }}>
        <span>{dateText}</span>
        {config.showLunarDate && (
          <>
            <span style={{ color: faint }}>|</span>
            <span title={ganzhiText(now)}>{lunarText(now)}</span>
          </>
        )}
      </div>

      {config.showQuote && (
        <p className="mt-3 text-[13px] flex items-center justify-center gap-2" style={{ color: faint }}>
          <span>「{quote.text}」</span>
          <span className="opacity-75">— {quote.from}</span>
        </p>
      )}
    </div>
  )
}
