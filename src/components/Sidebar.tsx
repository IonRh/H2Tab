import { Inbox, FolderOpen, Settings, Plus, RefreshCw, Loader2, LayoutGrid } from 'lucide-react'
import { useFavicon } from '../lib/hooks/useFavicon'

interface Props {
  /** 标签及其书签数 */
  tags: Array<[string, number]>
  activeTag?: string
  onSelectTag: (tag: string | undefined) => void
  onAdd: () => void
  onAddWidget: () => void
  onSettings: () => void
  onSync: () => void
  syncing: boolean
  /** 有壁纸时用白色系配色 */
  onWallpaper: boolean
}

/**
 * 左侧竖排导航。
 *
 * 窄条形态只放图标，hover 时浮出文字气泡——这样不挤占主内容区，
 * 网格能铺得更开。
 */
export function Sidebar({
  tags,
  activeTag,
  onSelectTag,
  onAdd,
  onAddWidget,
  onSettings,
  onSync,
  syncing,
  onWallpaper,
}: Props) {
  // 无壁纸时用主题色系，避免白底上看不见
  const divider = onWallpaper ? 'rgba(255,255,255,0.22)' : 'var(--border)'

  return (
    <nav
      className={`fixed left-3 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1 p-1.5 rounded-2xl ${
        onWallpaper ? 'glass' : 'glass-light'
      }`}
    >
      <RailButton
        onWallpaper={onWallpaper}
        label="全部书签"
        active={!activeTag}
        onClick={() => onSelectTag(undefined)}
      >
        <Inbox className="w-[18px] h-[18px]" />
      </RailButton>

      {tags.slice(0, 8).map(([tag, count]) => (
        <RailButton
          key={tag}
          onWallpaper={onWallpaper}
          label={tag}
          count={count}
          active={activeTag === tag}
          onClick={() => onSelectTag(activeTag === tag ? undefined : tag)}
        >
          <TagDot name={tag} active={activeTag === tag} onWallpaper={onWallpaper} />
        </RailButton>
      ))}

      <div className="h-px my-1 mx-1.5" style={{ background: divider }} />

      <RailButton onWallpaper={onWallpaper} label="添加书签" onClick={onAdd}>
        <Plus className="w-[18px] h-[18px]" />
      </RailButton>
      <RailButton onWallpaper={onWallpaper} label="添加组件" onClick={onAddWidget}>
        <LayoutGrid className="w-[18px] h-[18px]" />
      </RailButton>
      <RailButton onWallpaper={onWallpaper} label={syncing ? '同步中…' : '立即同步'} onClick={onSync}>
        {syncing ? (
          <Loader2 className="w-[18px] h-[18px] animate-spin" />
        ) : (
          <RefreshCw className="w-[18px] h-[18px]" />
        )}
      </RailButton>
      <RailButton onWallpaper={onWallpaper} label="设置" onClick={onSettings}>
        <Settings className="w-[18px] h-[18px]" />
      </RailButton>
    </nav>
  )
}

/**
 * Dock 里的单条图标。
 * favicon 加载失败时退回标题首字母，而不是留个空白圆——
 * 空白圆看起来像加载坏了。
 */
function DockIcon({ item }: { item: { url: string; title: string; favicon?: string } }) {
  const icon = useFavicon({ stored: item.favicon, url: item.url, size: 64 })

  if (!icon.src) {
    return (
      <span className="text-xs font-semibold" style={{ color: 'var(--foreground)' }}>
        {initialOf(item.title, item.url)}
      </span>
    )
  }

  return (
    <img
      key={icon.src}
      src={icon.src}
      alt=""
      className="w-5 h-5 object-contain"
      onLoad={icon.onLoad}
      onError={icon.onError}
    />
  )
}

/** 优先标题首字，同域名多个书签才区分得开 */
function initialOf(title: string, url: string): string {
  const t = title.trim()
  if (t) return (Array.from(t)[0] ?? '').toUpperCase()
  try {
    return new URL(url).hostname.replace(/^www\./, '').charAt(0).toUpperCase()
  } catch {
    return '?'
  }
}

/**
 * 标签的圆形色点。
 * 颜色由标签名哈希得出，同名标签永远同色，形成稳定的视觉记忆。
 *
 * 用实心圆 + 首字，而不是只放一个裸字：
 * 8 个裸字竖排会被看成一行文字流，圆底才让它读作「按钮」。
 */
function TagDot({
  name,
  active,
  onWallpaper,
}: {
  name: string
  active: boolean
  onWallpaper: boolean
}) {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  const hue = hash % 360

  // 激活时按钮本身已经变成白底/主色底，色点要反过来才看得见
  const bg = active
    ? onWallpaper
      ? `hsl(${hue} 60% 42%)`
      : 'rgba(0,0,0,0.22)'
    : `hsl(${hue} 62% ${onWallpaper ? 46 : 52}%)`

  return (
    <span
      className="w-[22px] h-[22px] rounded-full flex items-center justify-center text-[11px] font-semibold leading-none"
      style={{
        background: bg,
        color: '#fff',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28)',
      }}
    >
      {name.charAt(0)}
    </span>
  )
}

function RailButton({
  children,
  label,
  count,
  active,
  onClick,
  onWallpaper,
}: {
  children: React.ReactNode
  label: string
  /** 有数量时气泡里一并显示 */
  count?: number
  active?: boolean
  onClick: () => void
  onWallpaper: boolean
}) {
  return (
    <button
      onClick={onClick}
      className="group relative w-9 h-9 rounded-xl flex items-center justify-center transition-all"
      style={{
        background: active
          ? onWallpaper
            ? 'rgba(255,255,255,0.95)'
            : 'var(--primary)'
          : 'transparent',
        color: active
          ? onWallpaper
            ? '#1a1a1a'
            : 'var(--primary-foreground)'
          : onWallpaper
            ? 'rgba(255,255,255,0.9)'
            : 'var(--muted-foreground)',
      }}
      aria-label={count !== undefined ? `${label}，共 ${count} 个` : label}
    >
      {children}
      {/* 悬停气泡：侧栏只有单字，靠这个说清是什么 */}
      <span
        className="pointer-events-none absolute left-full ml-2 px-2 py-1 rounded-md text-xs whitespace-nowrap
                   opacity-0 group-hover:opacity-100 transition-opacity z-30 flex items-center gap-1.5"
        style={{
          background: 'rgba(0,0,0,0.8)',
          color: '#fff',
          backdropFilter: 'blur(6px)',
        }}
      >
        {label}
        {count !== undefined && (
          <span style={{ color: 'rgba(255,255,255,0.5)' }}>{count}</span>
        )}
      </span>
    </button>
  )
}

/** 底部圆形 dock，放最常用的置顶书签 */
export function Dock({
  items,
  onOpen,
  onSettings,
  onWallpaper,
  onWallpaperSettings,
}: {
  items: Array<{ id: string; title: string; url: string; favicon?: string }>
  onOpen: (url: string) => void
  onSettings: () => void
  onWallpaper: boolean
  /** 打开设置浮窗的壁纸分类 */
  onWallpaperSettings: () => void
}) {
  if (items.length === 0) return null

  const btnBg = onWallpaper ? 'rgba(255,255,255,0.2)' : 'var(--secondary)'
  const btnColor = onWallpaper ? '#fff' : 'var(--muted-foreground)'
  const dividerColor = onWallpaper ? 'rgba(255,255,255,0.24)' : 'var(--border)'

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-20">
      <div
        className={`flex items-center gap-2 px-3 py-2 rounded-2xl ${
          onWallpaper ? 'glass' : 'glass-light'
        }`}
      >
        {items.slice(0, 8).map((item) => (
          <button
            key={item.id}
            onClick={() => onOpen(item.url)}
            title={item.title}
            className="w-9 h-9 rounded-full flex items-center justify-center overflow-hidden
                       transition-transform hover:scale-110 active:scale-95"
            style={{ background: onWallpaper ? 'rgba(255,255,255,0.92)' : 'var(--muted)' }}
          >
            <DockIcon item={item} />
          </button>
        ))}

        <div className="w-px h-6 mx-0.5" style={{ background: dividerColor }} />

        <button
          onClick={onWallpaperSettings}
          title="更换壁纸"
          aria-label="更换壁纸"
          aria-haspopup="dialog"
          className="w-9 h-9 rounded-full flex items-center justify-center transition-transform hover:scale-110"
          style={{ background: btnBg, color: btnColor }}
        >
          <FolderOpen className="w-4 h-4" />
        </button>
        <button
          onClick={onSettings}
          title="设置"
          aria-label="设置"
          aria-haspopup="dialog"
          className="w-9 h-9 rounded-full flex items-center justify-center transition-transform hover:scale-110"
          style={{ background: btnBg, color: btnColor }}
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}
