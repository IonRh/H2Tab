import { useEffect, useRef, useState } from 'react'
import { Check, Upload, Loader2, Link2, Sparkles, Ban } from 'lucide-react'
import {
  pickImageFile,
  saveLocalWallpaper,
  deleteWallpaper,
  pruneWallpapers,
} from '../lib/wallpaper'
import type { AppearanceConfig, WallpaperSource } from '../lib/types'

interface Props {
  config: AppearanceConfig
  onChange: (patch: Partial<AppearanceConfig>) => Promise<unknown> | void
}

/**
 * 壁纸设置：本地上传 / 图片地址 / Bing 每日一图 / 不用图，以及模糊、暗化强度。
 * 外观设置页和右侧设置浮窗共用这一份内容，主题跟随全局。
 */
export function WallpaperSettings({ config, onChange }: Props) {
  const [busy, setBusy] = useState(false)
  const [urlInput, setUrlInput] = useState(
    config.wallpaper.type === 'url' ? config.wallpaper.url : ''
  )
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>()
  const noticeTimer = useRef<number>()

  const notify = (text: string, ok = true) => {
    setNotice({ ok, text })
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(undefined), 3500)
  }

  useEffect(() => () => window.clearTimeout(noticeTimer.current), [])

  const setSource = async (source: WallpaperSource) => {
    await onChange({ wallpaper: source })
    // 换了壁纸就把旧的本地图清掉，避免 IndexedDB 无限增长
    await pruneWallpapers(source.type === 'local' ? source.id : undefined)
  }

  const upload = async () => {
    const file = await pickImageFile()
    if (!file) return

    if (!file.type.startsWith('image/')) {
      notify('请选择图片文件', false)
      return
    }
    // 超过 20MB 压缩也会很慢，提醒一下
    if (file.size > 20 * 1024 * 1024) {
      notify('图片过大（超过 20MB），请换一张', false)
      return
    }

    setBusy(true)
    try {
      // 如果之前用的是本地壁纸，先记下旧 ID 以便清理
      const oldId = config.wallpaper.type === 'local' ? config.wallpaper.id : undefined
      const id = await saveLocalWallpaper(file)
      await setSource({ type: 'local', id })
      if (oldId && oldId !== id) await deleteWallpaper(oldId)
      notify('壁纸已更换')
    } catch (e) {
      notify(`设置失败：${(e as Error).message}`, false)
    } finally {
      setBusy(false)
    }
  }

  const useUrl = async () => {
    const url = urlInput.trim()
    if (!url) return
    if (!/^https?:\/\//i.test(url) && !url.startsWith('data:image/')) {
      notify('请填写以 http:// 或 https:// 开头的图片地址', false)
      return
    }
    await setSource({ type: 'url', url })
    notify('壁纸已更换')
  }

  const hasWallpaper = config.wallpaper.type !== 'none'
  const blur = config.wallpaperBlur ?? 0
  const dim = config.wallpaperDim ?? 0

  return (
    <div className="space-y-4">
      <section className="card p-4 space-y-2">
        <h2 className="text-sm font-semibold">壁纸来源</h2>

        <div className="space-y-2 pt-1">
          {/* 本地上传 */}
          <OptionRow
            icon={<Upload className="w-4 h-4" />}
            title="从本地上传"
            desc="图片会压缩到长边 2560 后存在浏览器里，不上传任何服务器"
            active={config.wallpaper.type === 'local'}
            onClick={upload}
            right={busy ? <Loader2 className="w-4 h-4 animate-spin" /> : undefined}
            disabled={busy}
          />

          {/* Bing 每日一图 */}
          <OptionRow
            icon={<Sparkles className="w-4 h-4" />}
            title="Bing 每日一图"
            desc="每天自动换成必应的当日图片"
            active={config.wallpaper.type === 'bing'}
            onClick={() => setSource({ type: 'bing' })}
          />

          {/* 图片地址 */}
          <div
            className="rounded-lg p-3"
            style={{
              border: `1px solid ${config.wallpaper.type === 'url' ? 'var(--primary)' : 'var(--border)'}`,
              background:
                config.wallpaper.type === 'url'
                  ? 'color-mix(in srgb, var(--primary) 8%, transparent)'
                  : undefined,
            }}
          >
            <div className="flex items-center gap-2 mb-2">
              <Link2 className="w-4 h-4" style={{ color: 'var(--muted-foreground)' }} />
              <span className="text-sm font-medium">使用图片地址</span>
            </div>
            <div className="flex gap-1.5">
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void useUrl()
                  }
                }}
                placeholder="https://example.com/bg.jpg"
                aria-label="壁纸图片地址"
                className="input flex-1 min-w-0"
                spellCheck={false}
              />
              <button
                type="button"
                onClick={() => void useUrl()}
                className="btn-primary shrink-0"
              >
                使用
              </button>
            </div>
          </div>

          {/* 不用壁纸 */}
          <OptionRow
            icon={<Ban className="w-4 h-4" />}
            title="不使用壁纸"
            desc="回到默认的渐变背景"
            active={config.wallpaper.type === 'none'}
            onClick={() => setSource({ type: 'none' })}
          />
        </div>

        {notice && (
          <p
            role={notice.ok ? 'status' : 'alert'}
            className="text-xs pt-1"
            style={{ color: notice.ok ? 'var(--success)' : 'var(--destructive)' }}
          >
            {notice.text}
          </p>
        )}
      </section>

      <section className="card p-4 space-y-4">
        <div>
          <h2 className="text-sm font-semibold">壁纸效果</h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--muted-foreground)' }}>
            {hasWallpaper
              ? '只调整壁纸本身，时钟、图标和文字始终保持清晰'
              : '先在上面选择一张壁纸，再调节模糊和暗化'}
          </p>
        </div>

        <div style={{ opacity: hasWallpaper ? 1 : 0.5 }}>
          <label className="block">
            <span className="flex items-center justify-between text-xs mb-1.5">
              <span style={{ color: 'var(--muted-foreground)' }}>壁纸模糊</span>
              <span className="tabular-nums">{blur} px</span>
            </span>
            <input
              type="range"
              min={0}
              max={30}
              step={1}
              value={blur}
              disabled={!hasWallpaper}
              onChange={(e) => void onChange({ wallpaperBlur: Number(e.target.value) })}
              className="w-full"
              style={{ accentColor: 'var(--primary)' }}
              aria-label="壁纸模糊强度"
            />
            <span
              className="block text-[11px] mt-1"
              style={{ color: 'var(--muted-foreground)' }}
            >
              0 为清晰（默认），数值越大背景越柔和
            </span>
          </label>
        </div>

        <div style={{ opacity: hasWallpaper ? 1 : 0.5 }}>
          <label className="block">
            <span className="flex items-center justify-between text-xs mb-1.5">
              <span style={{ color: 'var(--muted-foreground)' }}>暗化强度</span>
              <span className="tabular-nums">{dim}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={80}
              step={1}
              value={dim}
              disabled={!hasWallpaper}
              onChange={(e) => void onChange({ wallpaperDim: Number(e.target.value) })}
              className="w-full"
              style={{ accentColor: 'var(--primary)' }}
              aria-label="壁纸暗化强度"
            />
            <span
              className="block text-[11px] mt-1"
              style={{ color: 'var(--muted-foreground)' }}
            >
              图片较亮时调高，文字会更容易看清
            </span>
          </label>
        </div>
      </section>
    </div>
  )
}

function OptionRow({
  icon,
  title,
  desc,
  active,
  onClick,
  right,
  disabled,
}: {
  icon: React.ReactNode
  title: string
  desc: string
  active: boolean
  onClick: () => void
  right?: React.ReactNode
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className="w-full flex items-start gap-3 p-3 rounded-lg text-left transition-colors hover:bg-secondary disabled:opacity-50"
      style={{
        background: active
          ? 'color-mix(in srgb, var(--primary) 8%, transparent)'
          : undefined,
        border: `1px solid ${active ? 'var(--primary)' : 'var(--border)'}`,
      }}
    >
      <span className="mt-0.5 shrink-0" style={{ color: 'var(--muted-foreground)' }}>
        {icon}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span
          className="block text-[11px] mt-0.5 leading-relaxed"
          style={{ color: 'var(--muted-foreground)' }}
        >
          {desc}
        </span>
      </span>
      {right ?? (active ? <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--primary)' }} /> : null)}
    </button>
  )
}
