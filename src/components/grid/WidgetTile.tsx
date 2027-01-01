import { X } from 'lucide-react'
import type { Bookmark, WidgetState } from '../../lib/types'
import { WidgetCard, WIDGET_TITLES } from '../widgets/WidgetCard'
import { TileLabel } from './TileLabel'
import { resolveTone } from '../../lib/widgetTone'
import { useThemeDark } from '../../lib/hooks/useTheme'

interface Props {
  /** 组件实例。类型、色调、数据都在里面 */
  widget: WidgetState
  bookmarks: Bookmark[]
  onOpen: (b: Bookmark) => void
  /**
   * 页面是否有壁纸。
   * 现在卡片明暗只听主题设置，这个值已经不影响配色，
   * 保留成可选只是为了不改动上层一长串调用签名。
   */
  onWallpaper?: boolean
  onSync: () => void
  syncing: boolean
  onRemove: () => void
  onDataChange: (data: Record<string, unknown>) => void
  /** 「新书签」组件用：把浏览器书签收进 H2Tab */
  onAdd?: (b: Bookmark) => Promise<void>
  onManualAdd?: () => void
  onOpenManager?: () => void
  captureTotal?: number
  capturePending?: number
}

/**
 * 小组件的网格外壳。
 *
 * 实例数据由网格层直接传进来，不再自己回 storage 查——
 * 回查的写法在改色调后不会刷新，因为组件没被重挂载。
 */
export function WidgetTile({
  widget,
  bookmarks,
  onOpen,
  onSync,
  syncing,
  onRemove,
  onDataChange,
  onAdd,
  onManualAdd,
  onOpenManager,
  captureTotal,
  capturePending,
}: Props) {
  // 直接读当前生效的主题，设置里切换后卡片会自动跟着变
  const themeDark = useThemeDark()
  const tone = resolveTone(widget.tone, themeDark)

  return (
    <div className="relative w-full h-full group/w">
      <div
        className={`tile-widget-surface w-full overflow-hidden transition-colors duration-200 ${
          widget.type === 'capture' ? '' : `${tone.surface} tile-surface-hover`
        }`}
      >
        <WidgetCard
          widget={widget}
          bookmarks={bookmarks}
          onOpen={(url) => {
            // 小组件里点书签：这里有 url 没有 Bookmark，包一层最小对象
            const hit = bookmarks.find((b) => b.url === url)
            if (hit) onOpen(hit)
            else window.open(url, '_blank')
          }}
          /*
            两个都传：
            - onWallpaper 给只认布尔值的旧路径兜底
            - colors 是真正生效的配色，「强制浅色」在深色主题下
              必须靠它才能拿到深色文字
          */
          onWallpaper={tone.onWallpaper}
          colors={{ text: tone.text, sub: tone.sub, divider: tone.divider, fill: tone.fill }}
          onSync={onSync}
          syncing={syncing}
          onDataChange={onDataChange}
          onAdd={onAdd}
          onManualAdd={onManualAdd}
          onOpenManager={onOpenManager}
          captureTotal={captureTotal}
          capturePending={capturePending}
        />
      </div>

      {/* 名称底色跟着卡片走：深色卡片下方压白字会读不清 */}
      <TileLabel title={WIDGET_TITLES[widget.type] ?? '小组件'} onWallpaper={tone.onWallpaper} />

      <button
        onClick={(e) => {
          e.stopPropagation()
          onRemove()
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute right-1 top-1 p-0.5 rounded-full opacity-0 group-hover/w:opacity-100 focus-visible:opacity-100
                   transition-opacity z-20"
        style={{ background: 'rgba(0,0,0,0.45)' }}
        title="移除组件"
        aria-label="移除组件"
      >
        <X className="w-2.5 h-2.5 text-white" />
      </button>
    </div>
  )
}
