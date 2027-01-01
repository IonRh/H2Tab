import { useState } from 'react'
import { X, Trash2, Sun, Moon, Sparkles } from 'lucide-react'
import type { WidgetState, WidgetTone, WidgetType } from '../lib/types'
import { WIDGET_TITLES, WIDGET_ICONS } from './widgets/WidgetCard'
import { TONE_LABELS } from '../lib/widgetTone'

interface Props {
  widget: WidgetState
  onClose: () => void
  onSave: (next: WidgetState) => void
  onRemove: () => void
  /**
   * 页面是否有壁纸。
   * 面板现在统一用不透明卡片底，不再需要它决定配色，
   * 保留成可选只是为了不改动调用方。
   */
  onWallpaper?: boolean
}

const TONES: Array<{ value: WidgetTone; icon: React.ReactNode }> = [
  { value: 'auto', icon: <Sparkles className="w-3 h-3" /> },
  { value: 'light', icon: <Sun className="w-3 h-3" /> },
  { value: 'dark', icon: <Moon className="w-3 h-3" /> },
]

/**
 * 小组件的编辑面板。
 *
 * 各类组件能改的东西差别很大（倒数日改日期、便签改正文、番茄钟改时长），
 * 所以这里只做「通用项」——类型、色调、移除，
 * 内容本身在卡片上双击就地编辑更顺手。
 */
export function WidgetEditor({ widget, onClose, onSave, onRemove }: Props) {
  const [type, setType] = useState<WidgetType>(widget.type)
  const [tone, setTone] = useState<WidgetTone>(widget.tone ?? 'auto')

  /*
    编辑面板一律用不透明的卡片底，不再跟小组件卡片共用玻璃材质。
    之前用 .glass（白色 14% 不透明），背后的书签图标直接透进面板里，
    跟标题、按钮糊成一片，读都读不清。
    这里翻的是「设置」而不是「装饰」——表单必须清楚。
  */
  const textColor = 'var(--foreground)'
  const subColor = 'var(--muted-foreground)'
  const Icon = WIDGET_ICONS[type]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6 animate-fade-in"
      style={{ background: 'rgba(0,0,0,0.55)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl overflow-hidden animate-pop-in border shadow-2xl"
        style={{ background: 'var(--card)', color: 'var(--card-foreground)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-2 px-4 py-3"
          style={{ borderBottom: `1px solid ${subColor}33` }}
        >
          <span style={{ color: textColor }}>
            <Icon className="w-4 h-4" />
          </span>
          <span className="text-sm font-medium" style={{ color: textColor }}>
            编辑组件
          </span>
          <button
            onClick={onClose}
            className="ml-auto p-1 rounded hover:opacity-75 transition-opacity"
            style={{ color: subColor }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px]" style={{ color: subColor }}>
              组件类型
            </span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as WidgetType)}
              className="px-2 py-1.5 rounded-lg text-xs outline-none"
              style={{
                background: 'var(--muted)',
                color: textColor,
                border: `1px solid ${subColor}44`,
              }}
            >
              {(Object.keys(WIDGET_TITLES) as WidgetType[]).map((t) => (
                <option key={t} value={t} style={{ color: '#000' }}>
                  {WIDGET_TITLES[t]}
                </option>
              ))}
            </select>
          </label>

          {/* 色调：壁纸太花或太暗时，固定成浅色/深色卡片保证可读性 */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px]" style={{ color: subColor }}>
              卡片颜色
            </span>
            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-lg"
              style={{ background: 'var(--muted)' }}
            >
              {TONES.map((t) => {
                const active = tone === t.value
                return (
                  <button
                    key={t.value}
                    onClick={() => setTone(t.value)}
                    aria-pressed={active}
                    className="flex items-center justify-center gap-1 py-1.5 rounded-md text-[11px] transition-all duration-150
                               active:scale-95 focus-visible:ring-2 focus-visible:ring-ring"
                    style={{
                      background: active ? 'var(--background)' : 'transparent',
                      color: active ? 'var(--foreground)' : subColor,
                      boxShadow: active ? '0 1px 3px rgba(0,0,0,0.16)' : undefined,
                    }}
                  >
                    {t.icon}
                    {TONE_LABELS[t.value]}
                  </button>
                )
              })}
            </div>
          </div>

          <p className="text-[11px] leading-relaxed" style={{ color: subColor }}>
            尺寸拖卡片右下角改。便签、待办、倒数日的内容直接在卡片上编辑。
          </p>

          <div className="flex items-center gap-2 mt-1">
            <button
              onClick={onRemove}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] transition-opacity hover:opacity-75"
              style={{ background: 'rgba(239,68,68,0.18)', color: '#f87171' }}
            >
              <Trash2 className="w-3 h-3" />
              移除
            </button>
            <button
              onClick={() =>
                // 只在类型真的换了才清空数据：便签正文、待办清单是用户内容，
                // 单纯改个颜色不该把它们抹掉
                onSave({
                  ...widget,
                  type,
                  tone,
                  data: type === widget.type ? widget.data : undefined,
                })
              }
              className="ml-auto px-3 py-1.5 rounded-lg text-[11px] transition-all duration-150
                         hover:opacity-80 active:scale-95"
              style={{ background: 'rgba(128,128,128,0.22)', color: textColor }}
            >
              保存
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
