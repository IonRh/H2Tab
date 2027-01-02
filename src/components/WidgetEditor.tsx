import { useEffect, useRef, useState } from 'react'
import { X, Trash2 } from 'lucide-react'
import type { WidgetState, WidgetTone, WidgetType } from '../lib/types'
import { WIDGET_TITLES, WIDGET_ICONS } from './widgets/WidgetCard'
import { WidgetFields } from './widgets/WidgetFields'
import { TONE_LABELS } from '../lib/widgetTone'
import type { WidgetData } from '../lib/widgets/preferences'

interface Props {
  widget: WidgetState
  onClose: () => void
  onSave: (next: WidgetState) => void
  onRemove: () => void
  onWallpaper?: boolean
}

export function WidgetEditor({ widget, onClose, onSave, onRemove }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [type, setType] = useState(widget.type)
  const [tone, setTone] = useState<WidgetTone>(widget.tone ?? 'auto')
  const [drafts, setDrafts] = useState<Partial<Record<WidgetType, WidgetData>>>({})
  const changes = drafts[type]
  const data = { ...(type === widget.type ? widget.data : undefined), ...changes }
  const Icon = WIDGET_ICONS[type]

  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby="widget-editor-title" onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      onClose={onClose}
      className="m-auto w-[calc(100%_-_2rem)] max-w-sm max-h-[85dvh] overflow-auto rounded-2xl border border-border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-black/[0.55]">
      <form className="grid gap-4 p-4" onSubmit={(e) => {
        e.preventDefault()
        const timerSettingsChanged =
          (type === 'timer' || type === 'pomodoro') &&
          Object.keys(changes ?? {}).some((key) =>
            ['mode', 'minutes', 'durationSeconds', 'focus', 'rest', 'rounds'].includes(key) &&
            changes?.[key] !== widget.data?.[key]
          )
        if (timerSettingsChanged) delete data.run
        onSave({ ...widget, type, tone, data: Object.keys(data).length ? data : undefined })
      }}>
        <div className="flex items-center gap-2">
          <Icon className="size-4" aria-hidden="true" />
          <h2 id="widget-editor-title" className="font-semibold">编辑组件</h2>
          <button type="button" onClick={onClose} aria-label="关闭编辑" className="ml-auto grid size-11 place-items-center rounded-lg hover:bg-muted"><X className="size-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-xs text-muted-foreground">组件类型
            <select value={type} onChange={(e) => setType(e.target.value as WidgetType)} className="min-w-0 rounded-lg border border-border bg-background p-2 text-sm text-foreground">
              {(Object.keys(WIDGET_TITLES) as WidgetType[]).map((value) => <option key={value} value={value}>{WIDGET_TITLES[value]}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">卡片颜色
            <select value={tone} onChange={(e) => setTone(e.target.value as WidgetTone)} className="min-w-0 rounded-lg border border-border bg-background p-2 text-sm text-foreground">
              {(['auto', 'light', 'dark'] as const).map((value) => <option key={value} value={value}>{TONE_LABELS[value]}</option>)}
            </select>
          </label>
        </div>
        <WidgetFields type={type} data={data} onChange={(key, value) => setDrafts((prev) => ({ ...prev, [type]: { ...prev[type], [key]: value } }))} />
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <button type="button" onClick={onRemove} className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm hover:bg-muted"><Trash2 className="size-4" />移除</button>
          <button type="submit" className="min-h-11 rounded-lg bg-primary px-4 text-sm text-primary-foreground">保存</button>
        </div>
      </form>
    </dialog>
  )
}
