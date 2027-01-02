import { useEffect, useRef, useState } from 'react'
import { X, Check, CornerDownLeft, ChevronDown, History, Search } from 'lucide-react'
import { getSearchEngine, searchEngines } from '../lib/search'
import { clearSearchHistory, readSearchHistory, rememberSearch, removeSearchHistory } from '../lib/searchHistory'
import type { CustomSearchEngine, SearchEngine } from '../lib/types'

interface Props {
  value: string
  onChange: (v: string) => void
  engine: SearchEngine
  customEngines?: CustomSearchEngine[]
  onEngineChange: (e: SearchEngine) => void
  /** 回车走网络搜索 */
  onSearch: (q: string) => void
  /** 输入与某个书签标题完全匹配时，回车直接打开 */
  match: { title: string; url: string } | null
  onOpenMatch: (url: string) => void
  onWallpaper: boolean
  /** 聚焦或展开引擎菜单时为 true，外层据此虚化背景 */
  onActiveChange?: (active: boolean) => void
}

/**
 * 搜索框。
 * 左侧是当前搜索引擎的图标（点开可切换），右侧是清空按钮。
 * 有本地完全匹配时优先打开书签，否则走网络搜索。
 */
export function SearchBox({
  value,
  onChange,
  engine,
  customEngines,
  onEngineChange,
  onSearch,
  match,
  onOpenMatch,
  onWallpaper,
  onActiveChange,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [history, setHistory] = useState<string[]>([])
  const engineButtonRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [focused, setFocused] = useState(false)

  // 主动使用搜索（聚焦或展开引擎菜单）时通知外层虚化背景。
  // 搜索是一个「进入专注」的动作，背景糊掉能让输入框自己跳出来，
  // 也顺手把图标区的杂讯屏蔽掉。
  //
  // 不做自动聚焦：新标签页一打开就抢走焦点，用户还没决定要干什么，
  // 光标已经在了；而且要在浏览器夺回焦点后反复补焦，副作用比收益大。
  // 想直接打字的人按 `/` 就行，胶囊右侧一直挂着这个提示。
  const active = pickerOpen || focused
  const showHistory = active && !pickerOpen && !value.trim() && history.length > 0
  useEffect(() => {
    if (!active) return
    const refresh = () => setHistory(readSearchHistory())
    refresh()
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [active])

  useEffect(() => {
    onActiveChange?.(active)
  }, [active, onActiveChange])

  // 卸载时复位，否则关掉页面时遮罩会留在别处
  useEffect(() => () => onActiveChange?.(false), [onActiveChange])

  // 按 / 快速聚焦
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return
      const target = e.target
      if (e.key === '/' && target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], dialog[open]')) return
      if (e.key === '/' && document.activeElement !== inputRef.current) {
        e.preventDefault()
        inputRef.current?.focus()
        setPickerOpen(false)
      }
      if (e.key === 'Escape') {
        if (pickerOpen && engineBoxRef.current?.contains(document.activeElement)) {
          engineButtonRef.current?.focus()
        } else {
          if (boxRef.current?.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
            document.activeElement.blur()
          }
          setFocused(false)
        }
        setPickerOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickerOpen])

  // 点外面关闭引擎面板。
  // 不能用「fixed inset-0 的透明拦截层」：玻璃容器的 backdrop-filter 会把它
  // 的定位基准锁死在胶囊内部，拦截层根本铺不满视口，点空白就关不掉。
  const engineBoxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!pickerOpen && !active) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!engineBoxRef.current?.contains(target)) setPickerOpen(false)
      if (!boxRef.current?.contains(target)) setFocused(false)
    }
    // capture：赶在 input 的失焦逻辑前处理，行为更可预测
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [pickerOpen, active])

  const search = (query: string) => {
    rememberSearch(query)
    setFocused(false)
    onSearch(query)
  }

  const submit = () => {
    if (match) onOpenMatch(match.url)
    else if (value.trim()) search(value.trim())
  }

  const def = getSearchEngine(engine, customEngines)

  const textColor = onWallpaper ? '#fff' : 'var(--foreground)'
  const placeholderColor = onWallpaper ? 'rgba(255,255,255,0.8)' : 'var(--muted-foreground)'

  return (
    /**
     * 整块建一个独立的 stacking context 并压过网格（z-30）。
     * 不加的话，引擎选择面板的 z-20 只在自己这一层比大小，
     * 而网格格子是同一上下文里后渲染的 DOM，会直接盖住面板。
     */
    <div
      ref={boxRef}
      className="relative w-full max-w-xl mx-auto z-30"
      data-searchbox
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setFocused(false)
          setPickerOpen(false)
        }
      }}
    >
      <div
        className={`flex items-center gap-2 px-2 h-14 rounded-full shadow-none focus-within:outline focus-within:outline-2 focus-within:outline-ring ${
          onWallpaper ? 'glass' : 'glass-light'
        }`}
      >
        {/* 引擎切换 */}
        <div ref={engineBoxRef} className="relative shrink-0">
          <button
            ref={engineButtonRef}
            type="button"
            aria-label={`切换搜索引擎，当前：${def.name}`}
            aria-expanded={pickerOpen}
            aria-controls={pickerOpen ? 'search-engine-picker' : undefined}
            onClick={() => setPickerOpen((v) => !v)}
            className="flex items-center min-h-11 gap-1 px-2 rounded-full transition-colors hover:bg-secondary/60"
            title={`当前：${def.name}`}
          >
            {def.icon ? <img src={def.icon} alt="" draggable={false} className="size-6" /> : <Search aria-hidden="true" className="size-6" style={{ color: textColor }} />}
            <ChevronDown className="w-3 h-3" style={{ color: placeholderColor }} />
          </button>

          {pickerOpen && (
            <>
              <div
                id="search-engine-picker"
                role="group"
                aria-label="搜索引擎"
                className="absolute left-0 top-full mt-2 p-1 rounded-xl border bg-card text-card-foreground shadow-xl z-20 w-48 max-h-[45vh] overflow-auto"
              >
                {searchEngines(customEngines).map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    aria-pressed={e.id === def.id}
                    onClick={() => {
                      onEngineChange(e.id)
                      setPickerOpen(false)
                      inputRef.current?.focus()
                    }}
                    className={`w-full min-h-11 flex items-center gap-2 rounded-lg px-3 text-sm transition-colors hover:bg-secondary ${e.id === def.id ? 'bg-accent text-accent-foreground' : ''}`}
                  >
                    {e.icon ? <img src={e.icon} alt="" draggable={false} className="size-5 shrink-0" /> : <Search aria-hidden="true" className="size-5 shrink-0" />}
                    <span className="truncate">{e.name}</span>
                    {e.id === def.id && <Check aria-hidden="true" className="ml-auto w-4 h-4" />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <input
          ref={inputRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
          }}
          placeholder={`在 ${def.name} 中搜索，或输入书签名称`}
          aria-label="搜索网页或书签"
          className="min-w-0 flex-1 bg-transparent outline-none text-base placeholder:text-[color:var(--search-placeholder)]"
          style={{ color: textColor, '--search-placeholder': placeholderColor } as React.CSSProperties}
          autoComplete="off"
          aria-controls={showHistory ? 'search-history' : undefined}
          spellCheck={false}
        />

        {value ? (
          <button
            onClick={() => {
              onChange('')
              inputRef.current?.focus()
            }}
            className="grid place-items-center size-11 rounded-full transition-opacity hover:opacity-70 shrink-0"
            aria-label="清空"
          >
            <X className="w-4 h-4" style={{ color: placeholderColor }} />
          </button>
        ) : (
          <kbd
            className="mr-2 px-1.5 py-0.5 rounded text-xs shrink-0"
            style={{ color: placeholderColor, border: `1px solid ${onWallpaper ? 'rgba(255,255,255,0.25)' : 'var(--border)'}` }}
          >
            /
          </kbd>
        )}
      </div>

      {showHistory && (
        <section
          id="search-history"
          aria-label="历史搜索"
          className="absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl border text-card-foreground shadow-xl backdrop-blur-xl"
          style={{ background: 'color-mix(in srgb, var(--card) 94%, transparent)' }}
        >
          <div className="flex items-center justify-between px-4 pt-2 text-sm text-muted-foreground">
            <h2 className="flex items-center gap-2 font-medium"><History aria-hidden="true" className="size-4" />历史搜索</h2>
            <button
              type="button"
              aria-label="清空历史搜索"
              className="min-h-9 rounded-lg px-2 text-xs hover:bg-secondary hover:text-foreground"
              onClick={() => {
                clearSearchHistory()
                inputRef.current?.focus()
                setHistory([])
              }}
            >清空</button>
          </div>
          <ul className="flex max-h-[min(45dvh,20rem)] flex-wrap content-start gap-3 overflow-y-auto px-4 pb-4 pt-2">
            {history.map((query) => (
              <li key={query} className="flex max-w-full items-center rounded-lg bg-card shadow-sm">
                <button type="button" title={query} onClick={() => search(query)}
                  className="min-h-10 min-w-0 max-w-48 truncate rounded-l-lg pl-4 pr-2 text-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  {query}
                </button>
                <button type="button" aria-label={`删除搜索记录：${query}`} title="删除记录"
                  className="grid h-10 w-8 shrink-0 place-items-center rounded-r-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => {
                    inputRef.current?.focus()
                    setHistory(removeSearchHistory(query))
                  }}>
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {match && value && !showHistory && (
        <div
          className="absolute top-full mt-1 inset-x-5 text-xs flex items-center gap-1 min-w-0"
          style={{ color: onWallpaper ? 'rgba(255,255,255,0.65)' : 'var(--muted-foreground)' }}
        >
          <CornerDownLeft className="w-3 h-3" />
          <span className="truncate">回车打开「{match.title}」</span>
        </div>
      )}
    </div>
  )
}
