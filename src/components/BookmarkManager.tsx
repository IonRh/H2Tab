import { useEffect, useMemo, useState } from 'react'
import { X, Search, Folder, FolderOpen, Plus, Check, Loader2, ExternalLink } from 'lucide-react'
import type { Bookmark } from '../lib/types'
import {
  listFolders,
  listBrowserBookmarks,
  readFolder,
  RECENT_ID,
  hasBookmarkApi,
  isWebUrl,
  type BookmarkFolder,
  type BrowserBookmark,
} from '../lib/browserBookmarks'
import { newBookmark } from '../lib/ui'
import { useFavicon } from '../lib/hooks/useFavicon'
import { useDialogEnter } from '../lib/hooks/useDialogEnter'

interface Props {
  /** H2Tab 现有书签，用来判断哪些已收录 */
  existing: Bookmark[]
  onAdd: (b: Bookmark) => Promise<void>
  onClose: () => void
}

/**
 * 书签管理器。
 *
 * 布局照手机 / 主流书签管理器的常规做法：左边文件夹树，右边当前文件夹的书签。
 * 之所以不做成滚动长列表：浏览器书签常有几百条，一屏一屏往下翻很难定位，
 * 而「先选文件夹再看内容」只需要两次点击。
 *
 * 每个书签右侧有「+」，点一下收进 H2Tab 网格；已收录的显示绿勾。
 */
export function BookmarkManager({ existing, onAdd, onClose }: Props) {
  const [folders, setFolders] = useState<BookmarkFolder[]>([])
  const [activeId, setActiveId] = useState<string>(RECENT_ID)
  const [items, setItems] = useState<BrowserBookmark[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  /** 已收录的浏览器书签 id，避免重复添加 */
  const [added, setAdded] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  /** 全库条数。不能拿当前列表的长度当「最近添加」的计数——
   *  切到别的文件夹时那个数字会跟着变，看着像数据丢了 */
  const [total, setTotal] = useState(0)

  /*
    弹层一律实底。以前这里跟页面浮层共用玻璃材质——壁纸模式下是白色 14% 不透明，
    左边的书签图标会直接透到右边的列表里，读都读不清。
    弹层的职责是让人看清内容，不是装饰。
  */
  const subColor = 'var(--muted-foreground)'
  const textColor = 'var(--foreground)'

  /** H2Tab 已有 URL 的归一化集合，用来标记「已收录」 */
  const knownKeys = useMemo(() => {
    const s = new Set<string>()
    for (const b of existing) {
      try {
        const u = new URL(b.url)
        s.add(`${u.origin}${u.pathname}`.replace(/\/$/, ''))
      } catch {
        s.add(b.url)
      }
    }
    return s
  }, [existing])

  const isAdded = (url: string) => {
    try {
      const u = new URL(url)
      return knownKeys.has(`${u.origin}${u.pathname}`.replace(/\/$/, ''))
    } catch {
      return knownKeys.has(url)
    }
  }

  const loadTree = () => {
    listFolders()
      .then(setFolders)
      .finally(() => setLoading(false))
    listBrowserBookmarks().then((all) => setTotal(all.filter((b) => isWebUrl(b.url)).length))
  }

  // 载入文件夹树
  useEffect(() => {
    loadTree()
  }, [])

  // 切换文件夹时载入内容
  useEffect(() => {
    setLoading(true)
    readFolder(activeId)
      .then((c) => setItems(c.bookmarks))
      .finally(() => setLoading(false))
  }, [activeId])

  // 浏览器书签变化时刷新（用户可能在另一个窗口 Ctrl+D）
  useEffect(() => {
    if (!hasBookmarkApi()) return
    const reload = () => {
      loadTree()
      readFolder(activeId).then((c) => setItems(c.bookmarks))
    }
    chrome.bookmarks.onCreated.addListener(reload)
    chrome.bookmarks.onRemoved.addListener(reload)
    chrome.bookmarks.onChanged.addListener(reload)
    chrome.bookmarks.onMoved.addListener(reload)
    return () => {
      chrome.bookmarks.onCreated.removeListener(reload)
      chrome.bookmarks.onRemoved.removeListener(reload)
      chrome.bookmarks.onChanged.removeListener(reload)
      chrome.bookmarks.onMoved.removeListener(reload)
    }
  }, [activeId])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (b) => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)
    )
  }, [items, query])

  /** 当前文件夹节点，用来判断「空」是因为没书签还是因为内容都在子文件夹里 */
  const activeFolder = useMemo(() => {
    const find = (list: BookmarkFolder[]): BookmarkFolder | null => {
      for (const f of list) {
        if (f.id === activeId) return f
        const hit = find(f.children)
        if (hit) return hit
      }
      return null
    }
    return find(folders)
  }, [folders, activeId])

  const add = async (b: BrowserBookmark) => {
    setBusy(b.id)
    try {
      await onAdd(
        newBookmark({
          url: b.url,
          title: b.title,
          tags: b.folder && b.folder !== '未分类' ? [b.folder] : [],
        })
      )
      setAdded((prev) => new Set(prev).add(b.id))
    } finally {
      setBusy(null)
    }
  }

  // Esc 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!hasBookmarkApi()) {
    return (
      <Shell onClose={onClose}>
        <div className="flex-1 flex flex-col items-center justify-center gap-2 p-8 text-center">
          <Folder className="w-8 h-8 opacity-30" style={{ color: textColor }} />
          <p className="text-sm" style={{ color: textColor }}>
            读取不到浏览器书签
          </p>
          <p className="text-xs leading-relaxed max-w-xs" style={{ color: subColor }}>
            需要在扩展环境里运行，并允许「读取和修改书签」权限
          </p>
        </div>
      </Shell>
    )
  }

  return (
    <Shell onClose={onClose}>
      {/* 左：文件夹树 */}
      <div
        className="w-2/5 max-w-64 shrink-0 flex flex-col min-h-0"
        style={{ borderRight: '1px solid var(--border)' }}
      >
        <div className="p-2 shrink-0">
          <div
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg"
            style={{ background: 'var(--muted)' }}
          >
            <Search className="w-3.5 h-3.5 shrink-0" style={{ color: subColor }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索当前列表"
              aria-label="搜索当前列表"
              className="flex-1 min-w-0 bg-transparent outline-none text-xs"
              style={{ color: textColor }}
            />
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto px-1.5 pb-2">
          <FolderRow
            title="最近添加"
            count={total}
            active={activeId === RECENT_ID}
            onClick={() => setActiveId(RECENT_ID)}
            textColor={textColor}
            subColor={subColor}
                      />
          {folders.map((f) => (
            <FolderNode
              key={f.id}
              folder={f}
              depth={0}
              activeId={activeId}
              onSelect={setActiveId}
              textColor={textColor}
              subColor={subColor}
                          />
          ))}
        </div>
      </div>

      {/* 右：书签列表 */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <header className="px-4 py-3 border-b shrink-0" style={{ borderColor: 'var(--border)' }}>
          <h3 className="truncate text-sm font-semibold" style={{ color: textColor }}>
            {activeId === RECENT_ID ? '最近添加' : activeFolder?.title ?? '文件夹'}
          </h3>
          {!loading && (
            <p className="mt-0.5 text-xs" style={{ color: subColor }}>
              {activeFolder
                ? `当前层 ${items.length} 条 · 含子文件夹共 ${activeFolder.count} 条`
                : `显示 ${items.length} 条 · 共 ${total} 条网页书签`}
            </p>
          )}
        </header>
        <div className="flex-1 min-h-0 overflow-auto p-2">
          {loading ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin" style={{ color: subColor }} />
            </div>
          ) : visible.length === 0 ? (
            <EmptyFolder
              query={query}
              subfolders={activeFolder?.children.length ?? 0}
              descendantCount={activeFolder?.count ?? 0}
              subColor={subColor}
              textColor={textColor}
            />
          ) : (
            <ul className="flex flex-col">
              {visible.map((b) => {
                const done = added.has(b.id) || isAdded(b.url)
                return (
                  <li key={b.id}>
                    <div className="group/bm flex items-center gap-2 px-2 py-1.5 rounded-lg transition-colors hover:bg-muted">
                      <BookmarkIcon url={b.url} title={b.title} subColor={subColor} />
                      <button
                        onClick={() => isWebUrl(b.url) && window.open(b.url, '_blank')}
                        className="flex-1 min-w-0 text-left"
                        title={`${b.title}\n${b.url}`}
                      >
                        <div className="text-xs truncate" style={{ color: textColor }}>
                          {b.title}
                        </div>
                        <div className="text-[10px] truncate" style={{ color: subColor }}>
                          {hostOf(b.url)}
                        </div>
                      </button>

                      {isWebUrl(b.url) ? (
                        <button
                          onClick={() => !done && add(b)}
                          disabled={done || busy === b.id}
                          className="shrink-0 flex items-center gap-0.5 px-1.5 py-1 rounded text-[10px]
                                     transition-opacity hover:opacity-70 disabled:opacity-100"
                          style={{
                            background: done ? 'rgba(74,222,128,0.16)' : 'rgba(128,128,128,0.16)',
                            color: done ? '#4ade80' : textColor,
                          }}
                          title={done ? '已在 H2Tab 里' : '添加到网格'}
                        >
                          {busy === b.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : done ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Plus className="w-3 h-3" />
                          )}
                          {done ? '已收录' : '添加'}
                        </button>
                      ) : (
                        <span className="text-[10px] shrink-0" style={{ color: subColor }}>
                          不可收录
                        </span>
                      )}

                      <button
                        onClick={() => window.open(b.url, '_blank')}
                        className="shrink-0 p-1 rounded opacity-0 group-hover/bm:opacity-50 hover:!opacity-100"
                        style={{ color: subColor }}
                        title="打开"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </Shell>
  )
}

/** 弹层外壳：遮罩 + 卡片 + 关闭按钮 */
function Shell({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  // 入场动画播完要摘类，否则遮罩会成为 backdrop root，把半透明弹层的模糊吃掉
  const enter = useDialogEnter()
  return (
    <div
      ref={enter.ref}
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 ${enter.backdropClass}`}
      style={{ background: 'rgba(0,0,0,0.55)' }}
      onClick={onClose}
    >
      <div
        className={`dialog-surface w-full max-w-6xl h-[88dvh] flex flex-col rounded-2xl overflow-hidden ${enter.cardClass}`}
        style={{ color: 'var(--card-foreground)' }}
        role="dialog"
        aria-modal="true"
        aria-label="书签管理"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center px-4 py-2.5 shrink-0 border-b" style={{ borderColor: 'var(--border)' }}>
          <span className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
            书签管理
          </span>
          <button
            onClick={onClose}
            className="ml-auto p-1 rounded hover:opacity-70"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 flex">{children}</div>
      </div>
    </div>
  )
}

/** 文件夹树的一行。子文件夹缩进显示 */
function FolderNode({
  folder,
  depth,
  activeId,
  onSelect,
  textColor,
  subColor,
}: {
  folder: BookmarkFolder
  depth: number
  activeId: string
  onSelect: (id: string) => void
  textColor: string
  subColor: string
}) {
  const [open, setOpen] = useState(depth === 0)
  const hasChildren = folder.children.length > 0

  return (
    <>
      <FolderRow
        title={folder.title}
        count={folder.count}
        active={activeId === folder.id}
        onClick={() => onSelect(folder.id)}
        indent={depth * 12}
        expandable={hasChildren}
        expanded={open}
        onToggle={() => setOpen((v) => !v)}
        textColor={textColor}
        subColor={subColor}
              />
      {open &&
        folder.children.map((c) => (
          <FolderNode
            key={c.id}
            folder={c}
            depth={depth + 1}
            activeId={activeId}
            onSelect={onSelect}
            textColor={textColor}
            subColor={subColor}
                      />
        ))}
    </>
  )
}

function FolderRow({
  title,
  count,
  active,
  onClick,
  indent = 0,
  expandable,
  expanded,
  onToggle,
  textColor,
  subColor,
}: {
  title: string
  count: number
  active: boolean
  onClick: () => void
  indent?: number
  expandable?: boolean
  expanded?: boolean
  onToggle?: () => void
  textColor: string
  subColor: string
}) {
  return (
    <div
      className="flex items-center gap-1 rounded-lg mb-0.5 transition-colors"
      style={{
        paddingLeft: 6 + indent,
        background: active
          ? 'color-mix(in srgb, var(--primary) 14%, transparent)'
          : 'transparent',
      }}
    >
      {expandable ? (
        <button
          onClick={(e) => {
            e.stopPropagation()
            onToggle?.()
          }}
          className="shrink-0 p-0.5 opacity-50 hover:opacity-100"
          style={{ color: subColor }}
        >
          <span className="text-[8px]">{expanded ? '▼' : '▶'}</span>
        </button>
      ) : (
        <span className="w-3.5 shrink-0" />
      )}

      <button
        onClick={onClick}
        className="flex-1 min-w-0 flex items-center gap-1.5 py-1.5 pr-2 text-left"
        title={title}
        aria-current={active ? 'true' : undefined}
      >
        {active ? (
          <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: textColor }} />
        ) : (
          <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: subColor }} />
        )}
        <span
          className="text-xs truncate flex-1"
          style={{ color: active ? textColor : subColor }}
        >
          {title}
        </span>
        <span className="min-w-5 px-1 rounded-full text-[11px] text-center shrink-0 tabular-nums"
          style={{ color: subColor, background: 'var(--muted)' }}>
          {count}
        </span>
      </button>
    </div>
  )
}

/**
 * 空文件夹提示。
 *
 * 区分两种情况很重要：浏览器里很多顶层文件夹（比如「书签栏」）本身不放书签，
 * 内容全在子文件夹里。这时候说「这个文件夹是空的」是误导——
 * 用户会以为书签丢了。得告诉他去左边展开。
 */
function EmptyFolder({
  query,
  subfolders,
  descendantCount,
  subColor,
  textColor,
}: {
  query: string
  subfolders: number
  descendantCount: number
  subColor: string
  textColor: string
}) {
  if (query) {
    return (
      <div className="h-full flex items-center justify-center">
        <span className="text-xs" style={{ color: subColor }}>
          没有匹配的书签
        </span>
      </div>
    )
  }

  if (subfolders > 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-1.5 text-center px-6">
        <FolderOpen className="w-6 h-6 opacity-30" style={{ color: textColor }} />
        <span className="text-xs" style={{ color: textColor }}>
          {descendantCount > 0 ? '书签都在子文件夹里' : '当前文件夹没有书签'}
        </span>
        <span className="text-[11px] leading-relaxed" style={{ color: subColor }}>
          左边展开这个文件夹可以看到 {subfolders} 个子文件夹
        </span>
      </div>
    )
  }

  return (
    <div className="h-full flex items-center justify-center">
      <span className="text-xs" style={{ color: subColor }}>
        这个文件夹是空的
      </span>
    </div>
  )
}

function BookmarkIcon({
  url,
  title,
  subColor,
}: {
  url: string
  title: string
  subColor: string
}) {
  const icon = useFavicon({ url, size: 32 })
  if (!icon.src) {
    return (
      <span
        className="w-4 h-4 rounded-sm shrink-0 flex items-center justify-center text-[9px] font-semibold"
        style={{ background: 'rgba(128,128,128,0.25)', color: subColor }}
      >
        {(Array.from(title)[0] ?? '?').toUpperCase()}
      </span>
    )
  }
  return (
    <img
      src={icon.src}
      alt=""
      className="w-4 h-4 rounded-sm object-contain shrink-0"
      onLoad={icon.onLoad}
      onError={icon.onError}
    />
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
