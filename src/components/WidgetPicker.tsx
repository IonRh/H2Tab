import { X } from 'lucide-react'
import { useDialogEnter } from '../lib/hooks/useDialogEnter'
import type { WidgetType } from '../lib/types'
import { WIDGET_TITLES, WIDGET_ICONS } from './widgets/WidgetCard'

/** 分组展示，避免一次列十几个让人挑花眼 */
const GROUPS: Array<{ label: string; types: WidgetType[] }> = [
  {
    label: '书签数据',
    types: ['capture', 'recent', 'top', 'stats', 'sync'],
  },
  {
    label: '时间',
    types: ['clock', 'calendar', 'countdown', 'offwork', 'pomodoro', 'timer', 'worldclock'],
  },
  {
    label: '记录',
    types: ['record', 'note', 'todo', 'habit'],
  },
  {
    label: '文字',
    types: ['text', 'quote'],
  },
]

interface Props {
  onAdd: (type: WidgetType) => void
  onClose: () => void
  /** 已经有实例的类型，允许重复添加但提示一下 */
  existing: WidgetType[]
}

export function WidgetPicker({ onAdd, onClose, existing }: Props) {
  // 入场动画播完要摘类，否则遮罩会成为 backdrop root，把半透明弹层的模糊吃掉
  const enter = useDialogEnter()

  // 弹层统一实底，配色跟主题走（玻璃材质在背后的书签上会透成一片）
  const textColor = 'var(--foreground)'
  const subColor = 'var(--muted-foreground)'

  return (
    <div
      ref={enter.ref}
      className={`fixed inset-0 z-50 flex items-center justify-center p-6 ${enter.backdropClass}`}
      style={{ background: 'rgba(0,0,0,0.55)' }}
      onClick={onClose}
    >
      <div
        className={`dialog-surface w-full max-w-md max-h-[70vh] flex flex-col rounded-2xl overflow-hidden ${enter.cardClass}`}
        style={{ color: 'var(--card-foreground)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center px-4 py-3 shrink-0"
          style={{ borderBottom: `1px solid ${subColor}33` }}
        >
          <span className="text-sm font-medium" style={{ color: textColor }}>
            添加小组件
          </span>
          <button onClick={onClose} className="ml-auto p-1 rounded hover:opacity-75" style={{ color: subColor }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-3">
          {GROUPS.map((g) => (
            <div key={g.label} className="mb-3 last:mb-0">
              <div className="text-[11px] mb-1.5 px-1" style={{ color: subColor }}>
                {g.label}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {g.types.map((t) => {
                  const Icon = WIDGET_ICONS[t]
                  const has = existing.includes(t)
                  return (
                    <button
                      key={t}
                      onClick={() => onAdd(t)}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl text-left
                                 transition-all hover:scale-[1.02] active:scale-95"
                      style={{
                        background: 'var(--muted)',
                        border: '1px solid var(--border)',
                        color: textColor,
                      }}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="text-[11px] truncate flex-1">{WIDGET_TITLES[t]}</span>
                      {has && (
                        <span className="text-[9px] shrink-0" style={{ color: subColor }}>
                          已添加
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
