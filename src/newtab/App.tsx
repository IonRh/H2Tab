import { liveQuery } from 'dexie'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Loader2,
  X,
  Pin,
  Trash2,
  Archive,
  ExternalLink,
  Pencil,
  FolderOpen,
  Sun,
  Moon,
  Sparkles,
} from 'lucide-react'
import { useLibrary } from '../lib/hooks/useLibrary'
import { useTheme } from '../lib/hooks/useTheme'
import { Greeting } from '../components/Greeting'
import { Wallpaper } from '../components/Wallpaper'
import { BentoGrid } from '../components/grid/BentoGrid'
import { Sidebar, Dock } from '../components/Sidebar'
import { AddBookmarkDialog } from '../components/AddBookmarkDialog'
import { SettingsDialog } from '../components/SettingsDialog'
import { SearchBox } from '../components/SearchBox'
import { FolderDialog } from '../components/FolderDialog'
import { WidgetEditor } from '../components/WidgetEditor'
import { WidgetPicker } from '../components/WidgetPicker'
import { WIDGET_TITLES } from '../components/widgets/WidgetCard'
import { sendMessage, relativeTime } from '../lib/ui'
import { listBrowserBookmarks, findNewBookmarks, hasBookmarkApi } from '../lib/browserBookmarks'
import { BookmarkManager } from '../components/BookmarkManager'
import { useFavicon } from '../lib/hooks/useFavicon'
import { buildSearchUrl } from '../lib/search'
import {
  buildTiles,
  reorderLayout,
  setSpan,
  pruneLayout,
  defaultSpanForType,
  TILE_ID,
  rawId,
  kindOf,
  type GridTile,
} from '../lib/grid/layout'
import { getGrid, saveGrid, type GridConfig } from '../lib/settings'
import { loadWidgets, saveWidgetChanges } from '../lib/db/db'
import { patchAppearance } from '../lib/appearance'
import { TONE_LABELS } from '../lib/widgetTone'
import type { SettingsTab } from '../options/App'
import type {
  Bookmark,
  TabGroup,
  WidgetState,
  WidgetTone,
  WidgetType,
} from '../lib/types'

export function App() {
  const appearance = useTheme()
  const lib = useLibrary()

  const [query, setQuery] = useState('')
  const [activeTag, setActiveTag] = useState<string>()
  const [showAdd, setShowAdd] = useState(false)
  /** 设置浮窗当前打开的分类；null 表示关闭 */
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [toast, setToast] = useState<string>()
  /** 网格配置，null 表示还没读出来 */
  const [storedGrid, setGrid] = useState<GridConfig | null>(null)
  /** 右键菜单状态。三种目标各有自己的菜单项 */
  const [menu, setMenu] = useState<
    | { x: number; y: number; kind: 'bookmark'; bookmark: Bookmark }
    | { x: number; y: number; kind: 'folder'; group: TabGroup }
    | { x: number; y: number; kind: 'folderBookmark'; bookmark: Bookmark }
    | { x: number; y: number; kind: 'widget'; widgetId: string; widgetType?: string }
    | null
  >(null)
  /** 正在编辑的书签（右键 → 编辑） */
  const [editingBookmark, setEditingBookmark] = useState<Bookmark | null>(null)
  /** 当前打开的文件夹 */
  const [openedFolder, setOpenedFolder] = useState<TabGroup | null>(null)
  const [showWidgetPicker, setShowWidgetPicker] = useState(false)
  /** 浏览器书签管理面板 */
  const [showBookmarkManager, setShowBookmarkManager] = useState(false)
  /** 搜索框聚焦中：背景虚化 */
  const [searchActive, setSearchActive] = useState(false)
  /** 浏览器书签的总数与未收录数，给入口卡片显示 */
  const [browserStats, setBrowserStats] = useState({ total: 0, pending: 0 })
  /** 双击组件后正在编辑的那个 */
  const [editingWidget, setEditingWidget] = useState<string | null>(null)
  /** 缩放过程中的临时尺寸，不落盘 */
  const [previewSpan, setPreviewSpan] = useState<Record<string, { w: number; h: number }>>({})

  const toastTimer = useRef<number>()

  const showToast = useCallback((text: string) => {
    setToast(text)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(undefined), 2600)
  }, [])

  const gridWrites = useRef<Promise<void>>(Promise.resolve())
  const latestGrid = useRef<GridConfig | null>(null)

  useEffect(() => {
    let active = true
    let revision = 0
    const refresh = async () => {
      const current = ++revision
      const pending = gridWrites.current
      await pending.catch(() => undefined)
      const next = await getGrid()
      if (!active || current !== revision || pending !== gridWrites.current) return
      latestGrid.current = next
      setGrid(next)
    }
    const reload = () => { void refresh().catch(() => showToast('读取组件失败')) }
    const widgets = liveQuery(loadWidgets).subscribe({ next: reload, error: reload })
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes['config.grid']) reload()
    }
    const onFallback = (event: Event) => {
      if ((event as CustomEvent).detail?.key === 'config.grid') reload()
    }
    const storage = typeof chrome !== 'undefined' ? chrome.storage?.onChanged : undefined
    storage?.addListener(onChange)
    window.addEventListener('H2Tab:setting-changed', onFallback)
    reload()
    return () => {
      active = false
      widgets.unsubscribe()
      storage?.removeListener(onChange)
      window.removeEventListener('H2Tab:setting-changed', onFallback)
    }
  }, [showToast])

  // 标签页的书签快照可能不同，只在内存补齐布局，避免旧页面覆盖新顺序。
  const grid = useMemo(() => {
    if (!storedGrid || lib.loading) return storedGrid
    const all = buildTiles(lib.bookmarks, lib.groups, storedGrid.widgets, storedGrid.layout)
    return { ...storedGrid, layout: pruneLayout(storedGrid.layout, all) }
  }, [storedGrid, lib.loading, lib.bookmarks, lib.groups])

  const patchGrid = useCallback((next: GridConfig) => {
    const previous = latestGrid.current
    if (!previous) return
    latestGrid.current = next
    setGrid(next)
    const task = gridWrites.current.catch(() => undefined).then(async () => {
      await saveWidgetChanges(previous.widgets, next.widgets)
      if (JSON.stringify(previous.layout) !== JSON.stringify(next.layout) ||
          previous.columns !== next.columns || previous.hideWidgets !== next.hideWidgets) {
        await saveGrid(next)
      }
    })
    gridWrites.current = task
    void task.catch(() => showToast('保存组件或布局失败'))
  }, [showToast])

  // ------------------------------------------------------------ 数据筛选

  const visible = useMemo(() => {
    let list = lib.bookmarks.filter((b) => !b.isArchived)
    if (activeTag) list = list.filter((b) => b.tags.includes(activeTag))

    const q = query.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.url.toLowerCase().includes(q) ||
          b.tags.some((t) => t.toLowerCase().includes(q))
      )
    }
    return list
  }, [lib.bookmarks, activeTag, query])

  // ------------------------------------------------------------ 网格项

  /** 顶层书签 + 文件夹 + 小组件合成一条有序列表 */
  const tiles = useMemo(() => {
    if (!grid) return []
    // 传 id + type + 整个实例：网格靠 type 决定默认尺寸，
    // state 让卡片拿得到 tone/data，不必再异步回 storage 查一遍
    const widgetRefs = grid.hideWidgets
      ? []
      : grid.widgets.map((w) => ({ id: w.id, type: w.type, state: w }))
    return buildTiles(visible, lib.groups, widgetRefs, grid.layout)
  }, [visible, lib.groups, grid])

  const handleReorder = useCallback(
    (fromId: string, toId: string, placement?: 'before' | 'after') => {
      if (!grid) return
      const live = tiles.map((t) => ({ id: t.id, widgetType: t.widgetType }))
      const layout = reorderLayout(grid.layout, live, fromId, toId, placement)
      if (layout !== grid.layout) patchGrid({ ...grid, layout })
    },
    [grid, tiles, patchGrid]
  )

  const handleResize = useCallback(
    (tileId: string, w: number, h: number) => {
      if (!grid) return
      patchGrid({ ...grid, layout: setSpan(grid.layout, tileId, w, h) })
      // 真值已经写进 grid.layout，临时预览清掉，避免两处数据打架
      setPreviewSpan((prev) => {
        const next = { ...prev }
        delete next[tileId]
        return next
      })
    },
    [grid, patchGrid]
  )

  /** 文件夹里的书签也要能打开，走同一套逻辑 */
  const openGroupedBookmark = useCallback(
    (b: Bookmark) => {
      lib.touchBookmark(b.id)
      window.open(b.url, '_blank')
    },
    [lib]
  )

  /**
   * 把一个书签拖到另一个书签/文件夹上 → 自动合成文件夹（手机桌面的做法）。
   *
   * 拖到「文件夹」上表示加入那个文件夹；拖到「书签」上表示新建一个文件夹、
   * 把两者都装进去。空文件夹建了不留位置，也就不需要单独的「新建文件夹」按钮。
   */
  const handleMerge = useCallback(
    async (fromTileId: string, toTileId: string) => {
      const fromId = rawId(fromTileId)
      const toId = rawId(toTileId)
      const fromKind = kindOf(fromTileId)
      const toKind = kindOf(toTileId)

      if (fromKind !== 'bookmark') return

      try {
        if (toKind === 'folder') {
          // 拖进已有文件夹
          await lib.moveToFolder(fromId, toId)
          const g = lib.groups.find((x) => x.id === toId)
          showToast(`已加入「${g?.title ?? '文件夹'}」`)
        } else if (toKind === 'bookmark') {
          // 两个书签合并：建个新文件夹把两者装进去
          const a = lib.bookmarks.find((b) => b.id === fromId)
          const b = lib.bookmarks.find((b) => b.id === toId)
          if (!a || !b) return

          const folder = await lib.createFolder('新建文件夹')
          await lib.moveToFolder(a.id, folder.id)
          await lib.moveToFolder(b.id, folder.id)
          showToast('已合并成文件夹')
        }
      } catch (e) {
        showToast(`合并失败：${(e as Error).message}`)
      }
    },
    [lib, showToast]
  )

  /** 实际渲染用的布局：真实布局 + 缩放中的临时尺寸 */
  const effectiveLayout = useMemo(() => {
    if (Object.keys(previewSpan).length === 0) return grid?.layout ?? {}
    const out = { ...(grid?.layout ?? {}) }
    for (const [id, span] of Object.entries(previewSpan)) {
      out[id] = { w: span.w, h: span.h, order: out[id]?.order ?? 0 }
    }
    return out
  }, [grid, previewSpan])

  /**
   * 浏览器书签统计：总数 + 还没收进 H2Tab 的个数。
   *
   * 只在真的用了「书签管理」组件时才去读——否则每次开新标签页都要
   * 遍历一遍浏览器书签树，几百条的话白白拖慢首屏。
   */
  const hasCaptureWidget = !!grid?.widgets.some((w) => w.type === 'capture')
  useEffect(() => {
    if (!hasCaptureWidget) return

    const refresh = () => {
      listBrowserBookmarks().then((marks) => {
        const pending = findNewBookmarks(
          marks,
          lib.bookmarks.map((b) => b.url)
        ).length
        setBrowserStats({ total: marks.length, pending })
      })
    }
    refresh()

    if (!hasBookmarkApi()) return
    chrome.bookmarks.onCreated.addListener(refresh)
    chrome.bookmarks.onRemoved.addListener(refresh)
    chrome.bookmarks.onChanged.addListener(refresh)
    return () => {
      chrome.bookmarks.onCreated.removeListener(refresh)
      chrome.bookmarks.onRemoved.removeListener(refresh)
      chrome.bookmarks.onChanged.removeListener(refresh)
    }
  }, [hasCaptureWidget, lib.bookmarks])

  /** 置顶的进 dock */
  const dockItems = useMemo(
    () =>
      lib.bookmarks
        .filter((b) => b.isPinned && !b.isArchived)
        .slice(0, 8)
        .map((b) => ({
          id: b.id,
          title: b.title,
          url: b.url,
          favicon: b.favicon,
        })),
    [lib.bookmarks]
  )

  /** 侧栏标签，按使用次数排 */
  const tagList = useMemo(() => {
    const counts = new Map<string, number>()
    for (const b of lib.bookmarks) {
      if (b.isArchived) continue
      for (const t of b.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [lib.bookmarks])

  // ------------------------------------------------------------ 交互

  const openUrl = useCallback((url: string) => {
    window.open(url, '_blank')
  }, [])

  const openBookmark = useCallback(
    (b: Bookmark) => {
      lib.touchBookmark(b.id)
      window.open(b.url, '_blank')
    },
    [lib]
  )

  const searchWeb = (q: string) => {
    const engine = appearance?.searchEngine ?? 'bing'
    window.location.href = buildSearchUrl(engine, q, appearance?.customSearchEngines)
  }

  const handleSync = async () => {
    setSyncing(true)
    try {
      await gridWrites.current
      const result = await sendMessage<{
        success?: boolean
        pulled?: number
        pushed?: number
        error?: string
        skipped?: boolean
        reason?: string
      }>({ type: 'SYNC_NOW' })

      if (result.skipped) showToast(result.reason ?? '同步未启用')
      else if (result.success) {
        showToast(`同步完成：拉取 ${result.pulled} 条，推送 ${result.pushed} 条`)
        await lib.reload()
      } else showToast(`同步失败：${result.error}`)
    } catch (e) {
      showToast(`同步失败：${(e as Error).message}`)
    } finally {
      setSyncing(false)
    }
  }

  // 设置入口改为页面内右侧浮窗，不用再跳去独立的设置页
  const openSettings = useCallback(() => setSettingsTab('appearance'), [])
  const openWallpaperSettings = useCallback(() => setSettingsTab('wallpaper'), [])

  const onContextMenu = (e: React.MouseEvent, b: Bookmark) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, kind: 'bookmark', bookmark: b })
  }

  const onFolderBookmarkContextMenu = (e: React.MouseEvent, b: Bookmark) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, kind: 'folderBookmark', bookmark: b })
  }

  /** 文件夹和小组件的右键由网格层统一接管（它们的 DOM 外层不是书签） */
  const onTileContextMenu = useCallback((e: React.MouseEvent, tile: GridTile) => {
    e.preventDefault()
    e.stopPropagation()
    const pos = { x: e.clientX, y: e.clientY }
    if (tile.kind === 'folder' && tile.group) {
      setMenu({ ...pos, kind: 'folder', group: tile.group })
    } else if (tile.kind === 'widget' && tile.widgetId) {
      setMenu({ ...pos, kind: 'widget', widgetId: tile.widgetId, widgetType: tile.widgetType })
    } else if (tile.bookmark) {
      setMenu({ ...pos, kind: 'bookmark', bookmark: tile.bookmark })
    }
  }, [])

  const viewMode = appearance?.viewMode ?? 'grid'
  const hasWallpaper = appearance ? appearance.wallpaper.type !== 'none' : false

  // ------------------------------------------------------------ 渲染

  return (
    <div
      className={hasWallpaper ? 'min-h-screen' : 'newtab-bg min-h-screen'}
      style={
        {
          // 磨砂强度用 CSS 变量下发：磁贴数量多，逐层传 prop 太啰嗦
          '--tile-icon-blur': `${appearance?.iconBlur ?? 0}px`,
          '--tile-folder-blur': `${appearance?.folderBlur ?? 0}px`,
          // 小组件卡片的背板模糊与不透明度，同样走变量
          '--widget-blur': `${appearance?.widgetBlur ?? 28}px`,
          '--widget-alpha': String((appearance?.widgetOpacity ?? 62) / 100),
          /*
            弹层卡片的不透明度（文件夹 / 书签管理 / 添加组件）。
            挂在根节点上是因为弹层虽然 position:fixed，变量靠继承同样拿得到，
            省得每个弹层各传一遍 prop。默认 100% = 实底。
          */
          '--dialog-alpha': String((appearance?.dialogOpacity ?? 100) / 100),
        } as React.CSSProperties
      }
    >
      {appearance && (
        <Wallpaper
          source={appearance.wallpaper}
          blur={appearance.wallpaperBlur ?? 0}
          dim={appearance.wallpaperDim}
        />
      )}

      {/* 搜索聚焦 / 展开引擎面板时虚化背景。
          z-[25] 压在侧栏和 Dock（z-20）之上、搜索框（z-30）之下，
          pointer-events-none 保证不拦截点击，点空白处仍能让输入框失焦。 */}
      <div
        aria-hidden
        data-blur-overlay
        className={`fixed inset-0 z-[25] pointer-events-none transition-opacity duration-200 ${
          searchActive ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background: 'rgba(15, 23, 42, 0.12)',
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
        }}
      />

      <Sidebar
        tags={tagList}
        activeTag={activeTag}
        onSelectTag={setActiveTag}
        onAdd={() => setShowAdd(true)}
        onAddWidget={() => setShowWidgetPicker(true)}
        onSettings={openSettings}
        onSync={handleSync}
        syncing={syncing}
        onWallpaper={hasWallpaper}
      />

      <div className={`mx-auto px-4 pt-[4.5rem] pb-24 sm:px-20 sm:pt-14 ${viewMode === 'grid' && appearance?.gridColumns ? '' : 'max-w-6xl'}`}>
        {/* 顶部：问候 + 时钟 + 农历 + 每日一言 */}
        {appearance && <Greeting config={appearance} onWallpaper={hasWallpaper} />}

        {/* 搜索 */}
        <div className="mt-6">
          <SearchBox
            value={query}
            onChange={setQuery}
            engine={appearance?.searchEngine ?? 'bing'}
            customEngines={appearance?.customSearchEngines}
            onEngineChange={(e) => void patchAppearance({ searchEngine: e })}
            onSearch={searchWeb}
            match={exactTitleMatch(query, lib.bookmarks)}
            onOpenMatch={openUrl}
            onWallpaper={hasWallpaper}
            onActiveChange={setSearchActive}
          />
        </div>

        {/* 筛选提示 */}
        {activeTag && (
          <div className="mt-4 flex items-center justify-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs"
              style={{
                background: hasWallpaper ? 'rgba(15,23,42,0.65)' : 'var(--accent)',
                color: hasWallpaper ? '#fff' : 'var(--accent-foreground)',
              }}
            >
              {activeTag}
              <button onClick={() => setActiveTag(undefined)} aria-label="清除筛选">
                <X className="w-3 h-3" />
              </button>
            </span>
          </div>
        )}

        {/* 图标网格。「添加组件」已移到左侧栏，文件夹靠拖拽合并自动生成 */}
        <div className="relative isolate z-0 mt-8">
          {lib.loading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: hasWallpaper ? '#fff' : 'var(--muted-foreground)' }} />
            </div>
          ) : (visible.length === 0 && (viewMode !== 'grid' || !!activeTag || !!query.trim() || tiles.length === 0)) ? (
            <EmptyState
              hasFilter={!!query || !!activeTag}
              onAdd={() => setShowAdd(true)}
              onClear={() => {
                setQuery('')
                setActiveTag(undefined)
              }}
            />
          ) : viewMode === 'grid' && grid ? (
            <BentoGrid
              tiles={tiles}
              layout={effectiveLayout}
              columns={appearance?.gridColumns ?? 0}
              iconSize={appearance?.iconSize ?? 'medium'}
              iconBlur={appearance?.iconBlur ?? 0}
              folderBlur={appearance?.folderBlur ?? 0}
              bookmarks={lib.bookmarks}
              onOpen={openBookmark}
              onContextMenu={onContextMenu}
              onTileContextMenu={onTileContextMenu}
              onOpenFolder={setOpenedFolder}
              onReorder={handleReorder}
              onMerge={handleMerge}
              onResize={handleResize}
              onPreviewResize={(tileId, w, h) => {
                // 只改内存里的布局，让格子立刻跟着鼠标变大变小；
                // 真正落盘在松手时的 onResize
                setPreviewSpan((prev) => ({ ...prev, [tileId]: { w, h } }))
              }}
              onEditWidget={(id) => {
                setEditingWidget(id)
                setShowWidgetPicker(false)
              }}
              onWallpaper={hasWallpaper}
              // 有筛选条件时禁止拖拽：子集里的顺序不代表全局顺序
              reorderDisabled={!!activeTag || !!query.trim()}
              onToast={showToast}
              onSync={handleSync}
              syncing={syncing}
              onWidgetData={(id, data) => {
                if (!grid) return
                patchGrid({
                  ...grid,
                  widgets: grid.widgets.map((w) => (w.id === id ? { ...w, data } : w)),
                })
              }}
              onAddBookmark={async (b) => {
                await lib.addBookmark(b)
              }}
              onManualAddBookmark={() => setShowAdd(true)}
              onOpenBookmarkManager={() => setShowBookmarkManager(true)}
              captureTotal={browserStats.total}
              capturePending={browserStats.pending}
            />
          ) : (
            /* 卡片 / 列表 / 极简：保留原有的紧凑列表形态 */
            <CompactList
              bookmarks={visible}
              mode={viewMode}
              activeTag={activeTag}
              onOpen={openBookmark}
              onTagClick={setActiveTag}
              onWallpaper={hasWallpaper}
            />
          )}
        </div>
      </div>

      <Dock
        items={dockItems}
        onOpen={openUrl}
        onSettings={openSettings}
        onWallpaper={hasWallpaper}
        onWallpaperSettings={openWallpaperSettings}
      />

      {/* 右键菜单 */}
      {menu && (
        <ContextMenu
          menu={menu}
          onClose={() => setMenu(null)}
          onEditBookmark={() => {
            if (menu.kind !== 'bookmark' && menu.kind !== 'folderBookmark') return
            setEditingBookmark(menu.bookmark)
            setMenu(null)
          }}
          onTogglePin={() => {
            if (menu.kind !== 'bookmark') return
            lib.updateBookmark(menu.bookmark.id, { isPinned: !menu.bookmark.isPinned })
            setMenu(null)
          }}
          onArchive={() => {
            if (menu.kind !== 'bookmark') return
            lib.updateBookmark(menu.bookmark.id, { isArchived: true })
            setMenu(null)
            showToast('已归档')
          }}
          onDelete={() => {
            if (menu.kind !== 'bookmark') return
            lib.deleteBookmark(menu.bookmark.id)
            setMenu(null)
            showToast('已删除')
          }}
          onRemoveFromFolder={() => {
            if (menu.kind !== 'folderBookmark') return
            lib.moveToFolder(menu.bookmark.id, undefined)
            setMenu(null)
            showToast(`「${menu.bookmark.title}」已移出文件夹`)
          }}
          onOpenNew={() => {
            if (menu.kind !== 'bookmark' && menu.kind !== 'folderBookmark') return
            window.open(menu.bookmark.url, '_blank')
            setMenu(null)
          }}
          /* 文件夹 */
          onOpenFolder={() => {
            if (menu.kind !== 'folder') return
            setOpenedFolder(menu.group)
            setMenu(null)
          }}
          onRenameFolder={(title) => {
            if (menu.kind !== 'folder') return
            lib.renameFolder(menu.group.id, title)
            setOpenedFolder((f) => (f && f.id === menu.group.id ? { ...f, title } : f))
            setMenu(null)
            showToast('已重命名')
          }}
          onDeleteFolder={() => {
            if (menu.kind !== 'folder') return
            lib.deleteFolder(menu.group.id)
            setMenu(null)
            showToast('已删除文件夹，里面的书签已放回顶层')
          }}
          /* 小组件 */
          onEditWidget={() => {
            if (menu.kind !== 'widget') return
            setEditingWidget(menu.widgetId)
            setShowWidgetPicker(false)
            setMenu(null)
          }}
          onSetWidgetTone={(tone) => {
            if (menu.kind !== 'widget' || !grid) return
            const id = menu.widgetId
            patchGrid({
              ...grid,
              widgets: grid.widgets.map((w) => (w.id === id ? { ...w, tone } : w)),
            })
            setMenu(null)
            showToast(`卡片颜色：${TONE_LABELS[tone]}`)
          }}
          widgetTone={grid?.widgets.find((w) => w.id === (menu.kind === 'widget' ? menu.widgetId : ''))?.tone ?? 'auto'}
          onRemoveWidget={() => {
            if (menu.kind !== 'widget' || !grid) return
            const id = menu.widgetId
            const layout = { ...grid.layout }
            delete layout[TILE_ID.widget(id)]
            patchGrid({ ...grid, widgets: grid.widgets.filter((w) => w.id !== id), layout })
            setMenu(null)
            showToast('已移除组件')
          }}
        />
      )}

      {/* 编辑书签 */}
      {editingBookmark && (
        <AddBookmarkDialog
          initial={editingBookmark}
          existingTags={[...new Set(lib.bookmarks.flatMap((b) => b.tags))]}
          onClose={() => setEditingBookmark(null)}
          onSave={async (b) => {
            await lib.updateBookmark(b.id, {
              url: b.url,
              title: b.title,
              tags: b.tags,
              description: b.description,
              favicon: b.favicon,
            })
            setEditingBookmark(null)
            showToast('已保存')
          }}
        />
      )}

      {/* 文件夹内容 */}
      {openedFolder && (
        <FolderDialog
          group={openedFolder}
          members={lib.bookmarks.filter((b) => b.groupId === openedFolder.id && !b.isArchived)}
          candidates={lib.bookmarks.filter((b) => !b.isArchived && b.groupId !== openedFolder.id)}
          onClose={() => setOpenedFolder(null)}
          onRename={async (title) => {
            await lib.renameFolder(openedFolder.id, title)
            setOpenedFolder({ ...openedFolder, title })
          }}
          onDelete={async () => {
            await lib.deleteFolder(openedFolder.id)
            setOpenedFolder(null)
            showToast('已删除文件夹，里面的书签已放回顶层')
          }}
          onOpen={(b) => {
            openGroupedBookmark(b)
          }}
          onAdd={async (b) => {
            await lib.moveToFolder(b.id, openedFolder.id)
            showToast(`已移入「${b.title}」`)
          }}
          // 弹的是最外层的 AddBookmarkDialog（z-[60]），会浮在文件夹之上
          onContextMenu={onFolderBookmarkContextMenu}
        />
      )}

      {/* 编辑组件 */}
      {editingWidget && grid && (() => {
        const w = grid.widgets.find((x) => x.id === editingWidget)
        if (!w) return null
        return (
          <WidgetEditor
            widget={w}
            onClose={() => setEditingWidget(null)}
            onSave={(next) => {
              patchGrid({
                ...grid,
                widgets: grid.widgets.map((x) => (x.id === next.id ? next : x)),
              })
              setEditingWidget(null)
              showToast('已保存')
            }}
            onRemove={() => {
              const layout = { ...grid.layout }
              delete layout[TILE_ID.widget(editingWidget)]
              patchGrid({
                ...grid,
                widgets: grid.widgets.filter((x) => x.id !== editingWidget),
                layout,
              })
              setEditingWidget(null)
              showToast('已移除组件')
            }}
            onWallpaper={hasWallpaper}
          />
        )
      })()}

      {/* 浏览器书签管理 */}
      {showBookmarkManager && (
        <BookmarkManager
          existing={lib.bookmarks}
          onClose={() => setShowBookmarkManager(false)}
          onAdd={async (b) => {
            await lib.addBookmark(b)
            showToast(`已收录「${b.title}」`)
          }}
        />
      )}

      {/* 添加小组件 */}
      {showWidgetPicker && grid && (
        <WidgetPicker
          existing={grid.widgets.map((w) => w.type)}
          onClose={() => setShowWidgetPicker(false)}
          onAdd={(type) => {
            const w: WidgetState = { id: `${type}-${Date.now()}`, type }
            // 按类型给合适的初始尺寸：日历要 2×2 才装得下 6 行，
            // 倒数日 1×1 就够，一律 2×1 会有的大得空、有的挤不下
            const span = defaultSpanForType(w.type)
            // 先给完整网格补齐顺序，避免新组件跳到没有布局记录的书签前面。
            const allTiles = buildTiles(lib.bookmarks, lib.groups, grid.widgets, grid.layout)
            const layout = pruneLayout(grid.layout, allTiles)
            patchGrid({
              ...grid,
              widgets: [...grid.widgets, w],
              layout: setSpan(layout, TILE_ID.widget(w.id), span.w, span.h),
              hideWidgets: false,
            })
            setShowWidgetPicker(false)
            setEditingWidget(null)
            showToast(`已添加「${WIDGET_TITLES[type]}」`)
          }}
        />
      )}

      {/* 壁纸面板 */}
      {/* 设置浮窗：外观 / 壁纸 / 同步 / AI 标签都在这里调，改完直接看页面效果 */}
      {settingsTab && (
        <SettingsDialog
          initialTab={settingsTab}
          onClose={() => setSettingsTab(null)}
          onImported={lib.reload}
        />
      )}

      {/* 添加书签 */}
      {showAdd && (
        <AddBookmarkDialog
          onClose={() => setShowAdd(false)}
          onSave={async (bm) => {
            // 新书签排到最后（position 在事务内按最新数据计算）
            await lib.addBookmark(bm)
            setShowAdd(false)
            showToast('已添加')
          }}
          existingTags={lib.tags.map((t) => t.name)}
        />
      )}

      {/* 底部提示 */}
      {toast && (
        <div
          className="fixed top-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg text-sm animate-fade-up"
          style={{
            background: 'rgba(0,0,0,0.8)',
            color: '#fff',
            backdropFilter: 'blur(10px)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- 子组件

/** 过滤后的输入与某书签标题完全一致时返回它 */
function exactTitleMatch(q: string, bookmarks: Bookmark[]) {
  const key = q.trim().toLowerCase()
  if (!key) return null
  const hit = bookmarks.find((b) => b.title.toLowerCase() === key && !b.isArchived)
  return hit ? { title: hit.title, url: hit.url } : null
}

function EmptyState({
  hasFilter,
  onAdd,
  onClear,
}: {
  hasFilter: boolean
  onAdd: () => void
  onClear: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <p className="text-sm mb-4" style={{ color: 'var(--muted-foreground)' }}>
        {hasFilter ? '没有匹配的书签' : '还没有书签'}
      </p>
      <button
        onClick={hasFilter ? onClear : onAdd}
        className="px-4 py-2 rounded-lg text-sm font-medium transition-transform hover:scale-105"
        style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}
      >
        {hasFilter ? '清除筛选' : '添加第一个书签'}
      </button>
    </div>
  )
}

type MenuTarget =
  | { x: number; y: number; kind: 'bookmark'; bookmark: Bookmark }
  | { x: number; y: number; kind: 'folder'; group: TabGroup }
  | { x: number; y: number; kind: 'folderBookmark'; bookmark: Bookmark }
  | { x: number; y: number; kind: 'widget'; widgetId: string; widgetType?: string }

interface MenuAction {
  icon: React.ReactNode
  label: string
  action: () => void
  danger?: boolean
  /** 右侧的补充说明，比如当前值 */
  hint?: string
}

/**
 * 右键菜单。
 *
 * 书签、文件夹、小组件共用同一个菜单容器，但菜单项各不相同——
 * 「置顶」「归档」对文件夹毫无意义，硬塞进去只会让人误点。
 */
function ContextMenu({
  menu,
  onClose,
  onEditBookmark,
  onTogglePin,
  onArchive,
  onDelete,
  onRemoveFromFolder,
  onOpenNew,
  onOpenFolder,
  onRenameFolder,
  onDeleteFolder,
  onEditWidget,
  onSetWidgetTone,
  widgetTone,
  onRemoveWidget,
}: {
  menu: MenuTarget
  onClose: () => void
  onEditBookmark: () => void
  onTogglePin: () => void
  onArchive: () => void
  onDelete: () => void
  onRemoveFromFolder: () => void
  onOpenNew: () => void
  onOpenFolder: () => void
  onRenameFolder: (title: string) => void
  onDeleteFolder: () => void
  onEditWidget: () => void
  onSetWidgetTone: (tone: WidgetTone) => void
  /** 该组件当前的色调，用来打勾 */
  widgetTone: WidgetTone
  onRemoveWidget: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  // 点击菜单外面才关闭；菜单内部要能停留（重命名输入框）
  useOutsideClick(onClose, panelRef)
  /** 文件夹的重命名就地做，不再单开一个弹窗 */
  const [renaming, setRenaming] = useState<string | null>(null)

  let subtitle = ''
  let items: MenuAction[]

  if (menu.kind === 'bookmark' || menu.kind === 'folderBookmark') {
    const b = menu.bookmark
    subtitle = `${relativeTime(b.createdAt)} · ${hostOf(b.url)}`
    items = menu.kind === 'folderBookmark'
      ? [
          { icon: <ExternalLink className="w-3.5 h-3.5" />, label: '在新标签页打开', action: onOpenNew },
          { icon: <Pencil className="w-3.5 h-3.5" />, label: '编辑…', action: onEditBookmark },
          {
            icon: <FolderOpen className="w-3.5 h-3.5" />,
            label: '移出文件夹',
            action: onRemoveFromFolder,
          },
        ]
      : [
      { icon: <ExternalLink className="w-3.5 h-3.5" />, label: '在新标签页打开', action: onOpenNew },
      { icon: <Pencil className="w-3.5 h-3.5" />, label: '编辑…', action: onEditBookmark },
      {
        icon: <Pin className="w-3.5 h-3.5" />,
        label: b.isPinned ? '取消置顶' : '置顶到 Dock',
        action: onTogglePin,
      },
      { icon: <Archive className="w-3.5 h-3.5" />, label: '归档', action: onArchive },
      { icon: <Trash2 className="w-3.5 h-3.5" />, label: '删除', action: onDelete, danger: true },
    ]
  } else if (menu.kind === 'folder') {
    subtitle = `文件夹 · ${menu.group.title}`
    items = [
      { icon: <FolderOpen className="w-3.5 h-3.5" />, label: '打开', action: onOpenFolder },
      {
        icon: <Pencil className="w-3.5 h-3.5" />,
        label: '重命名…',
        action: () => setRenaming(menu.group.title),
      },
      {
        icon: <Trash2 className="w-3.5 h-3.5" />,
        label: '删除文件夹',
        action: onDeleteFolder,
        danger: true,
      },
    ]
  } else {
    subtitle = `小组件 · ${menu.widgetType ? (WIDGET_TITLES[menu.widgetType as WidgetType] ?? '') : ''}`
    items = [
      { icon: <Pencil className="w-3.5 h-3.5" />, label: '编辑…', action: onEditWidget },
      // 三个色调直接列在菜单里：壁纸一换就常常要调，
      // 每次都进编辑弹窗再保存太绕
      ...(Object.keys(TONE_LABELS) as WidgetTone[]).map((t) => ({
        icon:
          t === 'light' ? (
            <Sun className="w-3.5 h-3.5" />
          ) : t === 'dark' ? (
            <Moon className="w-3.5 h-3.5" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          ),
        label: `卡片颜色：${TONE_LABELS[t]}`,
        hint: widgetTone === t ? '✓' : undefined,
        action: () => onSetWidgetTone(t),
      })),
      {
        icon: <Trash2 className="w-3.5 h-3.5" />,
        label: '移除',
        action: onRemoveWidget,
        danger: true,
      },
    ]
  }

  // 防止菜单超出边界
  const x = Math.min(menu.x, window.innerWidth - 210)
  const y = Math.min(menu.y, window.innerHeight - 230)

  return (
    /*
      层级必须压在所有弹层之上。
      文件夹弹层是 z-50（还自带一层半透明遮罩），菜单如果留在 z-40，
      在文件夹里右键书签时整块会被遮罩压暗、点击也被拦掉。
      编辑弹窗是 z-[60]，菜单点「编辑…」时会自己先 setMenu(null)，
      所以抬到 z-[100] 不会挡住它。
    */
    <div className="fixed inset-0 z-[100]" onClick={onClose} onContextMenu={(e) => e.preventDefault()}>
      <div
        ref={panelRef}
        className="absolute min-w-[190px] py-1 rounded-lg shadow-xl"
        style={{
          left: x,
          top: y,
          background: 'rgba(28,28,32,0.96)',
          backdropFilter: 'blur(14px)',
          border: '1px solid rgba(255,255,255,0.1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-3 py-1.5 text-[11px] truncate"
          style={{ color: 'rgba(255,255,255,0.45)' }}
        >
          {subtitle}
        </div>

        {renaming !== null ? (
          <div className="px-2 pb-1.5">
            <input
              autoFocus
              defaultValue={renaming}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const v = e.currentTarget.value.trim()
                  if (v) onRenameFolder(v)
                  else onClose()
                }
                if (e.key === 'Escape') onClose()
              }}
              onBlur={(e) => {
                const v = e.currentTarget.value.trim()
                if (v && v !== renaming) onRenameFolder(v)
                else onClose()
              }}
              className="w-full px-2 py-1 rounded text-xs outline-none"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#eee' }}
            />
          </div>
        ) : (
          items.map((it) => (
            <button
              key={it.label}
              onClick={it.action}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors hover:bg-white/10"
              style={{ color: it.danger ? '#ff6b6b' : '#eee' }}
            >
              {it.icon}
              <span className="flex-1 truncate">{it.label}</span>
              {it.hint && (
                <span className="shrink-0 tabular-nums" style={{ color: '#7dd3a0' }}>
                  {it.hint}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  )
}


/** 点击组件外部时触发回调 */
/**
 * 点击 `panelRef` 之外的地方时触发回调。
 *
 * 必须忽略面板内部的点击：某些菜单项（重命名）要在面板里展开输入框，
 * 无差别关闭的话点一下就整块没了。
 */
function useOutsideClick(onOutside: () => void, panelRef: React.RefObject<HTMLElement>) {
  const ref = useRef(onOutside)
  ref.current = onOutside

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const panel = panelRef.current
      if (panel && e.target instanceof Node && panel.contains(e.target)) return
      ref.current()
    }
    // 用 capture 阶段，确保在其它 click 处理器之前拿到事件
    document.addEventListener('click', handler, true)
    return () => document.removeEventListener('click', handler, true)
  }, [panelRef])
}

/**
 * 列表行的小图标。
 * 拿不到图标时整个隐掉，而不是留个破图——列表行本来就窄，
 * 一个模糊的占位块比没有更碍眼。
 */
function ListIcon({ bookmark }: { bookmark: Bookmark }) {
  const icon = useFavicon({ stored: bookmark.favicon, url: bookmark.url, size: 64 })
  if (!icon.src) return null
  return (
    <img
      key={icon.src}
      src={icon.src}
      alt=""
      className="w-5 h-5 rounded shrink-0"
      onLoad={icon.onLoad}
      onError={icon.onError}
    />
  )
}

/** 紧凑列表形态，供卡片/列表/极简视图复用 */
function CompactList({
  bookmarks,
  mode,
  activeTag,
  onOpen,
  onTagClick,
  onWallpaper,
}: {
  bookmarks: Bookmark[]
  mode: string
  activeTag?: string
  onOpen: (b: Bookmark) => void
  onTagClick: (t: string) => void
  onWallpaper: boolean
}) {
  const rowBg = onWallpaper ? 'rgba(255,255,255,0.1)' : 'var(--card)'
  const rowBorder = onWallpaper ? 'none' : '1px solid var(--border)'
  const titleColor = onWallpaper ? '#fff' : 'var(--foreground)'
  const subColor = onWallpaper ? 'rgba(255,255,255,0.55)' : 'var(--muted-foreground)'

  return (
    <div className="flex flex-col gap-1.5">
      {bookmarks.map((b) => (
        <button
          key={b.id}
          onClick={() => onOpen(b)}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-colors"
          style={{ background: rowBg, border: rowBorder, backdropFilter: 'blur(8px)' }}
        >
          <ListIcon bookmark={b} />
          <div className="flex-1 min-w-0">
            <div className="text-sm truncate" style={{ color: titleColor }}>
              {b.title}
            </div>
            {mode !== 'minimal' && (
              <div className="text-[11px] truncate" style={{ color: subColor }}>
                {b.tags.join(' · ') || hostOf(b.url)}
              </div>
            )}
          </div>
          {mode !== 'minimal' &&
            b.tags.slice(0, 3).map((t) => (
              <span
                key={t}
                onClick={(e) => {
                  e.stopPropagation()
                  onTagClick(t)
                }}
                className="px-1.5 py-0.5 rounded text-[10px] shrink-0"
                style={{
                  background:
                    activeTag === t
                      ? onWallpaper
                        ? 'rgba(255,255,255,0.9)'
                        : 'var(--primary)'
                      : onWallpaper
                        ? 'rgba(255,255,255,0.14)'
                        : 'var(--secondary)',
                  color:
                    activeTag === t
                      ? onWallpaper
                        ? '#1a1a1a'
                        : 'var(--primary-foreground)'
                      : onWallpaper
                        ? 'rgba(255,255,255,0.8)'
                        : 'var(--secondary-foreground)',
                }}
              >
                {t}
              </span>
            ))}
        </button>
      ))}
    </div>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
