import { useEffect, useState } from 'react'
import { BookmarkPlus, Sparkles, Loader2, Check, Settings, RefreshCw, X } from 'lucide-react'
import { useTheme } from '../lib/hooks/useTheme'
import { db, appendBookmark } from '../lib/db/db'
import { sendMessage, newBookmark, faviconUrl } from '../lib/ui'

type Phase = 'idle' | 'suggesting' | 'saving' | 'saved'

/** 工具栏弹窗：保存当前标签页，带 AI 标签推荐 */
export function App() {
  useTheme()

  const [page, setPage] = useState<{ url: string; title: string } | null>(null)
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [note, setNote] = useState<string>()
  const [alreadySaved, setAlreadySaved] = useState(false)
  const [existingTags, setExistingTags] = useState<string[]>([])

  // 读取当前标签页 + 已有标签
  useEffect(() => {
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (!tab?.url) return
      setPage({ url: tab.url, title: tab.title ?? tab.url })
      setTitle(tab.title ?? tab.url)

      // 已经存过就提示，避免重复
      const hit = await db.bookmarks.where('url').equals(tab.url).first()
      if (hit && !hit.deletedAt) setAlreadySaved(true)
    })

    db.tags
      .filter((t) => !t.deletedAt)
      .toArray()
      .then((list) => setExistingTags(list.map((t) => t.name)))
  }, [])

  const suggest = async () => {
    if (!page) return
    setPhase('suggesting')
    setNote(undefined)
    try {
      const res = await sendMessage<{
        tags: string[]
        source: 'ai' | 'rule'
        warning?: string
      }>({ type: 'AI_TAGS', page: { url: page.url, title } })

      setTags((prev) => [...new Set([...prev, ...res.tags])])
      if (res.source === 'rule') {
        setNote(res.warning ? 'AI 不可用，已用规则推荐' : '已用规则推荐（设置页可启用 AI）')
      }
    } catch (e) {
      setNote(`推荐失败：${(e as Error).message}`)
    } finally {
      setPhase('idle')
    }
  }

  const save = async () => {
    if (!page) return
    setPhase('saving')
    try {
      const bm = newBookmark({
        url: page.url,
        title: title.trim() || page.url,
        tags,
      })
      // 直接写库，不必绕后台——popup 有扩展上下文。
      // position 在事务内按最新数据计算，快速连续保存也不会和前一条撞号。
      await appendBookmark(bm)
      await ensureTags(tags)

      chrome.runtime.sendMessage({ type: 'DATA_CHANGED' }).catch(() => {})

      // 顺手同步一次，让别处尽快看到
      sendMessage({ type: 'SYNC_NOW' }).catch(() => {
        // 同步未启用或失败都不影响本地保存
      })

      setPhase('saved')
      setAlreadySaved(true)
      setTimeout(() => setPhase('idle'), 1600)
    } catch (e) {
      setNote(`保存失败：${(e as Error).message}`)
      setPhase('idle')
    }
  }

  const addTag = () => {
    const t = tagInput.trim()
    if (t && !tags.includes(t)) setTags([...tags, t])
    setTagInput('')
  }

  const openOptions = () => {
    chrome.runtime.openOptionsPage()
    window.close()
  }

  if (!page) {
    return (
      <div className="p-4 text-sm" style={{ color: 'var(--muted-foreground)' }}>
        无法读取当前标签页
      </div>
    )
  }

  const isBusy = phase === 'suggesting' || phase === 'saving'

  return (
    <div className="p-4" style={{ background: 'var(--background)', minHeight: '100vh' }}>
      {/* 顶部：站点信息 */}
      <div className="flex items-start gap-2.5 mb-3">
        <img
          src={faviconUrl(page.url, 48) || undefined}
          alt=""
          width={32}
          height={32}
          className="rounded shrink-0"
          onError={(e) => {
            ;(e.currentTarget as HTMLImageElement).style.visibility = 'hidden'
          }}
        />
        <div className="flex-1 min-w-0">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input text-sm font-medium"
            placeholder="标题"
          />
          <div className="text-[11px] truncate mt-1" style={{ color: 'var(--muted-foreground)' }}>
            {page.url}
          </div>
        </div>
      </div>

      {alreadySaved && (
        <div
          className="mb-3 px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5"
          style={{ background: 'var(--secondary)', color: 'var(--secondary-foreground)' }}
        >
          <Check className="w-3 h-3" />
          这个页面已在书签中
        </div>
      )}

      {/* 标签区 */}
      <div className="mb-2">
        <div className="flex flex-wrap gap-1 mb-1.5">
          {tags.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px]"
              style={{ background: 'var(--secondary)', color: 'var(--secondary-foreground)' }}
            >
              {t}
              <button onClick={() => setTags(tags.filter((x) => x !== t))}>
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-1.5">
          <input
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addTag()
              }
            }}
            placeholder="加标签，回车确认"
            className="input text-xs flex-1"
            list="popup-tags"
          />
          <datalist id="popup-tags">
            {existingTags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <button
            onClick={suggest}
            disabled={isBusy}
            className="btn-ghost border shrink-0 px-2"
            title="AI 推荐标签"
          >
            {phase === 'suggesting' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {note && (
        <p className="text-[11px] mb-2" style={{ color: 'var(--muted-foreground)' }}>
          {note}
        </p>
      )}

      {/* 操作 */}
      <div className="flex gap-2 mt-3">
        <button onClick={save} disabled={isBusy} className="btn-primary flex-1">
          {phase === 'saving' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : phase === 'saved' ? (
            <Check className="w-4 h-4" />
          ) : (
            <BookmarkPlus className="w-4 h-4" />
          )}
          {phase === 'saved' ? '已保存' : '保存书签'}
        </button>
      </div>

      <div className="flex items-center justify-between mt-3 pt-2 border-t">
        <button
          onClick={() => sendMessage({ type: 'SYNC_NOW' }).catch(() => {})}
          className="text-[11px] inline-flex items-center gap-1 hover:opacity-70"
          style={{ color: 'var(--muted-foreground)' }}
        >
          <RefreshCw className="w-3 h-3" />
          同步
        </button>
        <button
          onClick={openOptions}
          className="text-[11px] inline-flex items-center gap-1 hover:opacity-70"
          style={{ color: 'var(--muted-foreground)' }}
        >
          <Settings className="w-3 h-3" />
          设置
        </button>
      </div>
    </div>
  )
}

/** 把新出现的标签补进标签表 */
async function ensureTags(names: string[]) {
  const now = new Date().toISOString()
  for (const name of names) {
    const t = name.trim()
    if (!t) continue
    const existing = await db.tags.get(t)
    if (!existing) {
      await db.tags.put({ id: t, name: t, clickCount: 0, createdAt: now, updatedAt: now })
    } else if (existing.deletedAt) {
      await db.tags.put({ ...existing, deletedAt: undefined, updatedAt: now })
    }
  }
}
