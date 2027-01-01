import { useEffect, useState } from 'react'
import { X, Sparkles, Loader2, Link2 } from 'lucide-react'
import type { Bookmark } from '../lib/types'
import { encodeBookmarkIcon } from '../lib/bookmarkIcon'
import { sendMessage, newBookmark } from '../lib/ui'

interface Props {
  onClose: () => void
  onSave: (b: Bookmark) => Promise<void>
  existingTags: string[]
  /** 传了就是「编辑」模式，会预先填好各字段并保留原来的 id/位置等 */
  initial?: Bookmark
}

/**
 * 手动添加 / 编辑书签。
 * 输入 URL 后可以点「AI 推荐标签」，后台会抓标题并让模型分类。
 */
export function AddBookmarkDialog({ onClose, onSave, existingTags, initial }: Props) {
  const [url, setUrl] = useState(initial?.url ?? '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [tags, setTags] = useState<string[]>(initial?.tags ?? [])
  const [tagInput, setTagInput] = useState('')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [suggesting, setSuggesting] = useState(false)
  const [note, setNote] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [customIcon, setCustomIcon] = useState(initial?.favicon?.startsWith('data:image/png;base64,') ? initial.favicon : undefined)
  const [iconBusy, setIconBusy] = useState(false)

  // 补全协议头，用户经常只粘贴 example.com
  const normalizeUrl = (raw: string) => {
    const t = raw.trim()
    if (!t) return ''
    return /^https?:\/\//i.test(t) ? t : `https://${t}`
  }

  const suggest = async () => {
    const target = normalizeUrl(url)
    if (!target) {
      setNote('请先填写网址')
      return
    }
    setSuggesting(true)
    setNote(undefined)
    try {
      const res = await sendMessage<{
        tags: string[]
        description?: string
        source: 'ai' | 'rule'
        warning?: string
      }>({
        type: 'AI_TAGS',
        page: { url: target, title: title || target },
      })

      setTags((prev) => [...new Set([...prev, ...res.tags])])
      if (res.description && !description) setDescription(res.description)

      if (res.source === 'rule') {
        setNote(
          res.warning
            ? `AI 不可用（${res.warning}），已用规则推荐`
            : '已用规则推荐标签（可在设置页启用 AI）'
        )
      } else {
        setNote('AI 已推荐标签')
      }
    } catch (e) {
      setNote(`推荐失败：${(e as Error).message}`)
    } finally {
      setSuggesting(false)
    }
  }

  const addTag = () => {
    const t = tagInput.trim()
    if (!t) return
    setTags((prev) => (prev.includes(t) ? prev : [...prev, t]))
    setTagInput('')
  }

  const save = async () => {
    const target = normalizeUrl(url)
    if (!target) {
      setNote('网址不能为空')
      return
    }
    setSaving(true)
    try {
      if (initial) {
        // 编辑：保留 id / position / 点击数等，只覆盖用户改得动的字段。
        // favicon 跟着域名走——换了网址还留着旧图标会张冠李戴
        const hostChanged = safeHost(initial.url) !== safeHost(target)
        await onSave({
          ...initial,
          url: target,
          title: title.trim() || target,
          tags,
          description: description.trim() || undefined,
          favicon: customIcon ?? (hostChanged || initial.favicon?.startsWith('data:image/png;base64,') ? undefined : initial.favicon),
        })
      } else {
        await onSave(
          newBookmark({
            url: target,
            title: title.trim() || target,
            tags,
            description: description.trim() || undefined,
            favicon: customIcon,
          })
        )
      }
    } finally {
      setSaving(false)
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

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fade-in"
      style={{ background: 'rgba(0,0,0,0.45)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-xl shadow-xl p-5 animate-pop-in"
        style={{ background: 'var(--card)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Link2 className="w-4 h-4" />
            {initial ? '编辑书签' : '添加书签'}
          </h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-secondary">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <Field label="网址">
            <input
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              className="input"
              spellCheck={false}
            />
          </Field>

          <Field label="标题">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="留空则使用网址"
              className="input"
            />
          </Field>

          <div className="flex items-center gap-3 rounded-lg border p-2">
            {customIcon && <img src={customIcon} alt="自定义图标预览" className="size-9 rounded-md object-contain" />}
            <label className="btn-ghost cursor-pointer focus-within:ring-2 focus-within:ring-ring">
              {iconBusy ? '正在处理图片…' : '上传图标'}
              <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                disabled={iconBusy || saving}
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  setIconBusy(true)
                  setNote(undefined)
                  try {
                    setCustomIcon(await encodeBookmarkIcon(file))
                  } catch (error) {
                    setNote(`读取图标失败：${(error as Error).message}`)
                  } finally {
                    setIconBusy(false)
                  }
                }} />
            </label>
            {customIcon && <button type="button" className="btn-ghost" onClick={() => setCustomIcon(undefined)} disabled={iconBusy}>恢复默认</button>}
          </div>

          <Field label="标签">
            <div className="flex flex-wrap gap-1.5 mb-2">
              {tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs"
                  style={{ background: 'var(--secondary)', color: 'var(--secondary-foreground)' }}
                >
                  {t}
                  <button
                    onClick={() => setTags(tags.filter((x) => x !== t))}
                    className="hover:opacity-70"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addTag()
                  }
                }}
                placeholder="输入后回车添加"
                className="input flex-1"
                list="tag-suggestions"
              />
              <datalist id="tag-suggestions">
                {existingTags.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
              <button onClick={suggest} disabled={suggesting} className="btn-ghost border shrink-0">
                {suggesting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                AI 推荐
              </button>
            </div>
          </Field>

          <Field label="描述（可选）">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="一句话说明"
              className="input"
            />
          </Field>

          {note && (
            <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>
              {note}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="btn-ghost">
            取消
          </button>
          <button onClick={save} disabled={saving || iconBusy} className="btn-primary">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {initial ? '保存修改' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** 只取域名，用来判断改标题时要不要重取 favicon */
function safeHost(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs mb-1" style={{ color: 'var(--muted-foreground)' }}>
        {label}
      </span>
      {children}
    </label>
  )
}
