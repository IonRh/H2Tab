import { useEffect, useRef } from 'react'
import { Inbox, FolderOpen, Settings, Plus, RefreshCw, Loader2, LayoutGrid, Menu, X } from 'lucide-react'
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
  const menu = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 640px)')
    const closeOnDesktop = () => {
      if (desktop.matches) menu.current?.close()
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  const run = (action: () => void) => {
    menu.current?.close()
    action()
  }

  const renderItems = (mobile: boolean) => {
    const glass = onWallpaper && !mobile
    const divider = glass ? 'rgba(255,255,255,0.22)' : 'var(--border)'

    return (
      <>
        <RailButton
          onWallpaper={glass}
          label="全部书签"
          active={!activeTag}
          onClick={() => run(() => onSelectTag(undefined))}
        >
          <Inbox className="w-[18px] h-[18px]" />
        </RailButton>

        {(mobile ? tags : tags.slice(0, 8)).map(([tag, count]) => (
          <RailButton
            key={tag}
            onWallpaper={glass}
            label={tag}
            count={count}
            active={activeTag === tag}
            onClick={() => run(() => onSelectTag(activeTag === tag ? undefined : tag))}
          >
            <TagDot name={tag} active={activeTag === tag} onWallpaper={glass} />
          </RailButton>
        ))}

        <div className="h-px my-1 mx-1.5" style={{ background: divider }} />

        <RailButton onWallpaper={glass} label="添加书签" onClick={() => run(onAdd)}>
          <Plus className="w-[18px] h-[18px]" />
        </RailButton>
        <RailButton onWallpaper={glass} label="添加组件" onClick={() => run(onAddWidget)}>
          <LayoutGrid className="w-[18px] h-[18px]" />
        </RailButton>
        <RailButton onWallpaper={glass} label={syncing ? '同步中…' : '立即同步'} onClick={() => run(onSync)}>
          {syncing ? (
            <Loader2 className="w-[18px] h-[18px] animate-spin" />
          ) : (
            <RefreshCw className="w-[18px] h-[18px]" />
          )}
        </RailButton>
        <RailButton onWallpaper={glass} label="设置" onClick={() => run(onSettings)}>
          <Settings className="w-[18px] h-[18px]" />
        </RailButton>
      </>
    )
  }

  return (
    <>
      <nav
        aria-label="书签导航"
        className={`fixed left-3 top-1/2 -translate-y-1/2 z-20 hidden sm:flex flex-col gap-1 p-1.5 rounded-2xl ${
          onWallpaper ? 'glass' : 'glass-light'
        }`}
      >
        {renderItems(false)}
      </nav>
      <button
        type="button"
        aria-label="打开导航"
        aria-haspopup="dialog"
        aria-controls="mobile-navigation"
        onClick={() => menu.current?.showModal()}
        className={`absolute left-4 top-3 z-20 grid size-11 place-items-center rounded-xl sm:hidden ${
          onWallpaper ? 'glass text-white' : 'glass-light text-foreground'
        }`}
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>
      <dialog
        ref={menu}
        id="mobile-navigation"
        aria-labelledby="mobile-navigation-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close()
        }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-72 max-w-[calc(100%-2rem)]
                   overflow-hidden border-r border-border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-black/50"
      >
        <div className="flex h-full flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
          <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
            <h2 id="mobile-navigation-title" className="pl-1 text-sm font-semibold">导航</h2>
            <button
              type="button"
              aria-label="关闭导航"
              onClick={() => menu.current?.close()}
              className="grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-muted"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </header>
          <nav aria-label="书签导航" className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-3">
            {renderItems(true)}
          </nav>
        </div>
      </dialog>
    </>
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
      className="group relative flex min-h-11 w-full shrink-0 items-center gap-3 rounded-xl px-3 text-left transition-colors hover:bg-muted sm:h-9 sm:min-h-0 sm:w-9 sm:justify-center sm:px-0"
      style={{
        background: active
          ? onWallpaper
            ? 'rgba(255,255,255,0.95)'
            : 'var(--primary)'
          : undefined,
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
      <span className="min-w-0 flex-1 truncate text-sm sm:hidden">{label}</span>
      {count !== undefined && <span className="text-xs tabular-nums sm:hidden">{count}</span>}
      {/* 悬停气泡：侧栏只有单字，靠这个说清是什么 */}
      <span
        className="pointer-events-none absolute left-full hidden sm:flex ml-2 px-2 py-1 rounded-md text-xs whitespace-nowrap
                   opacity-0 group-hover:opacity-100 transition-opacity z-30 items-center gap-1.5"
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
