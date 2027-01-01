import { FolderOpen, Bookmark } from 'lucide-react'
import type { WidgetColors } from './WidgetCard'

interface Props {
  /** 浏览器里有多少个书签，显示在卡片上 */
  total: number
  /** 还没收进 H2Tab 的个数 */
  pending: number
  onOpen: () => void
  onWallpaper: boolean
  /** 外壳算好的配色，强制浅/深色时不能让文字还跟主题走 */
  colors?: WidgetColors
}

/**
 * 「书签管理」入口卡片。
 *
 * 它不在卡片里直接列书签——浏览器书签常有几百条，塞进 2×2 的格子里
 * 既看不完也点不准。这里只做入口，点击后打开完整的管理面板
 * （左侧文件夹树 + 右侧列表）。
 *
 * 视觉参照常见的功能入口卡：大图标 + 主标题 + 行动号召，
 * 让「这里能点」这件事一眼可见。
 */
export function BookmarkManagerTile({ total, pending, onOpen, onWallpaper, colors }: Props) {
  const textColor = colors?.text ?? 'var(--foreground)'
  const subColor = colors?.sub ?? 'var(--muted-foreground)'

  return (
    <button
      onClick={onOpen}
      className="relative w-full h-full rounded-[var(--widget-radius,16px)] flex items-center gap-1.5 px-2 text-left
                 transition-shadow duration-150 hover:shadow-md
                 focus:outline-none focus-visible:ring-2 group/mgr"
      style={{
        background: onWallpaper ? 'color-mix(in srgb, var(--card) 92%, transparent)' : 'var(--card)',
        border: onWallpaper ? '1px solid rgba(255,255,255,0.22)' : '1px solid var(--border)',
        backdropFilter: onWallpaper ? 'blur(14px)' : undefined,
      }}
    >
      {/* 图标底板：绿色渐变，和浏览器书签的通用色一致 */}
      <div
        className="shrink-0 size-9 rounded-xl [[data-icon-size=small]_&]:size-7 flex items-center justify-center
                   shadow-sm"
        style={{
          background: 'linear-gradient(135deg, #4ade80, #22c55e)',
          boxShadow: '0 4px 14px rgba(34,197,94,0.35)',
        }}
      >
        <Bookmark className="w-4 h-4 text-white" fill="currentColor" strokeWidth={0} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span
            className="shrink-0 text-xs font-semibold"
            style={{ color: textColor }}
          >
            书签
          </span>
          {pending > 0 && (
            <span
              className="min-w-0 max-w-full truncate text-[10px] px-1 py-0.5 rounded-full tabular-nums"
              style={{ background: 'rgba(34,197,94,0.18)', color: '#22c55e' }}
              title={`${pending} 个还没收进 H2Tab`}
            >
              +{pending}
            </span>
          )}
        </div>
        <div
          className="text-xs mt-0.5 flex items-center gap-0.5 truncate"
          style={{ color: subColor }}
        >
          立即查看
          <span className="transition-transform group-hover/mgr:translate-x-0.5">»</span>
        </div>
      </div>

      <FolderOpen
        className="absolute right-2 top-2 w-3.5 h-3.5 opacity-0 group-hover/mgr:opacity-50 transition-opacity"
        style={{ color: textColor }}
      />

      {/* 总数放右下角，不占主视觉 */}
      <span
        className="absolute right-2 bottom-1 text-[9px] tabular-nums"
        style={{ color: subColor }}
      >
        {total > 0 ? `${total} 项` : ''}
      </span>
    </button>
  )
}
