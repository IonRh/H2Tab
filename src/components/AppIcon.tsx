import { TileLabel } from './grid/TileLabel'
import type { Bookmark } from '../lib/types'
import { useFavicon } from '../lib/hooks/useFavicon'

interface Props {
  bookmark: Bookmark
  onOpen: (b: Bookmark) => void
  onContextMenu?: (e: React.MouseEvent, b: Bookmark) => void
  /** 有壁纸时文字用白色，否则跟随主题色 */
  onWallpaper: boolean
}

/**
 * 应用图标磁贴。
 *
 * 视觉：圆角方块图标 + 下方一行名字，像手机桌面。
 * 图标优先用站点真实 favicon——比统一字母块更容易一眼认出；
 * 拿不到时退回「标题首字母 + 由域名哈希决定的稳定渐变色」，
 * 保证每个站点颜色固定、不跳变。
 */
export function AppIcon({ bookmark, onOpen, onContextMenu, onWallpaper }: Props) {
  const icon = useFavicon({
    stored: bookmark.favicon,
    url: bookmark.url,
    size: 128,
  })
  const iconSrc = icon.src
  const showLetter = !icon.loaded || !iconSrc

  return (
    <button
      onClick={() => onOpen(bookmark)}
      onContextMenu={onContextMenu ? (e) => onContextMenu(e, bookmark) : undefined}
      className="group flex flex-col items-center w-full min-w-0 focus-visible:outline-none"
      title={bookmark.title}
    >
      <div
        className="tile-square tile-lift relative flex items-center justify-center group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2"
        // 告诉样式表这块是字母兜底，别给它加磨砂背景
        data-fallback={showLetter ? 'true' : undefined}
        style={{
          // 字母兜底需要一块底色才看得见；真图标默认全透明，
          // 开了磨砂时才由 index.css 的 data-icon-frost 规则补背景
          background: showLetter ? gradientFor(bookmark.url) : undefined,
          boxShadow: showLetter ? '0 1px 2px rgba(0,0,0,.12)' : undefined,
        }}
      >
        {showLetter ? (
          <span className="text-white text-xl font-medium select-none">
            {fallbackInitial(bookmark.title, bookmark.url)}
          </span>
        ) : null}
        {iconSrc && (
          <img
            draggable={false}
            key={iconSrc}
            src={iconSrc}
            alt=""
            // 留 6% 内缩：图标自带白底的站点（如 Google 系）不会顶到圆角边缘。
            // icon-in 让图片加载完再淡入，否则一格格地「啪」弹出来很跳
            className={`icon-in absolute size-full object-contain p-[6%] ${showLetter ? 'invisible' : ''}`}
            style={{ borderRadius: 'inherit' }}
            onLoad={icon.onLoad}
            onError={icon.onError}
          />
        )}

        {/* 置顶标记：图标底透明后白色点看不见，改用主题色 + 描边 */}
        {bookmark.isPinned && (
          <span
            className="absolute top-0 right-0 w-2 h-2 rounded-full"
            style={{
              background: 'var(--primary)',
              boxShadow: '0 0 0 1.5px var(--background)',
            }}
          />
        )}
      </div>

      <TileLabel title={bookmark.title} onWallpaper={onWallpaper} />
    </button>
  )
}

/**
 * 拿不到 favicon 时的兜底字符。
 *
 * 优先取标题首字而不是域名首字：同一个域名下常有多个书签
 * （github.com/foo、github.com/bar），只取域名会得到完全相同的字母和颜色，
 * 网格里就认不出来了。标题首字撞车的概率低得多。
 */
function fallbackInitial(title: string, url: string): string {
  const t = title.trim()
  // Array.from 按码点切分，中文和 emoji 都不会被截成半个字符
  if (t) return (Array.from(t)[0] ?? '').toUpperCase()

  try {
    return new URL(url).hostname.replace(/^www\./, '').charAt(0).toUpperCase()
  } catch {
    return '?'
  }
}

/**
 * 由域名哈希出稳定的渐变色。
 * 同一个站点永远同一个颜色——这点很重要，否则每次打开颜色都变，
 * 反而比统一颜色更难认。
 */
function gradientFor(url: string): string {
  let hash = 0
  const host = safeHost(url)
  for (let i = 0; i < host.length; i++) {
    hash = (hash * 31 + host.charCodeAt(i)) >>> 0
  }
  const hue = hash % 360
  return `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 40) % 360} 72% 46%))`
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}
