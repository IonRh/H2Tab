import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { type WidgetData } from '../../lib/widgets/preferences'

interface Entry { id: string; text: string; createdAt: number }

export function RecordWidget({ data, onData, color, subColor }: { data?: WidgetData; onData: (data: WidgetData) => void; color: string; subColor: string }) {
  const entries = Array.isArray(data?.entries) ? data.entries.filter((entry): entry is Entry => Boolean(entry) && typeof entry === 'object' && typeof (entry as Entry).id === 'string' && typeof (entry as Entry).text === 'string' && typeof (entry as Entry).createdAt === 'number') : []
  const [editing, setEditing] = useState<string>()
  const [draft, setDraft] = useState('')
  const reset = () => { setEditing(undefined); setDraft('') }
  const save = () => {
    const value = draft.trim()
    if (!value) return
    onData({ ...data, entries: editing ? entries.map((entry) => entry.id === editing ? { ...entry, text: value } : entry) : [{ id: crypto.randomUUID(), text: value, createdAt: Date.now() }, ...entries] })
    reset()
  }
  return <div className="flex h-full flex-col gap-2" style={{ color }}>
    <div className="flex shrink-0 gap-1">
      <input aria-label={editing ? '修改记录' : '添加记录'} placeholder={editing ? '修改记录…' : '写一条记录…'} value={draft} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); save() } else if (e.key === 'Escape') reset() }}
        className="widget-field min-w-0 flex-1 rounded-lg bg-[var(--widget-fill)] px-2 text-xs" style={{ '--widget-sub': subColor } as React.CSSProperties} />
      <button onClick={save} aria-label={editing ? '保存修改' : '添加记录'} disabled={!draft.trim()} className="grid size-8 place-items-center rounded bg-[var(--widget-fill)] disabled:opacity-50">{editing ? '存' : <Plus className="size-4" />}</button>
    </div>
    {editing && <button onClick={reset} className="self-start text-xs underline">取消修改</button>}
    <ul className="min-h-0 flex-1 overflow-auto">
      {!entries.length && <li className="text-xs" style={{ color: subColor }}>还没有记录</li>}
      {entries.map((entry) => <li key={entry.id} className="flex items-start gap-1 border-b border-current/10 py-1">
        <div className="min-w-0 flex-1 break-words text-xs"><p>{entry.text}</p><time className="text-[10px]" style={{ color: subColor }}>{new Date(entry.createdAt).toLocaleString('zh-CN')}</time></div>
        <button className="grid size-7 place-items-center rounded hover:bg-[var(--widget-fill)]" aria-label={`编辑记录：${entry.text}`} onClick={() => { setEditing(entry.id); setDraft(entry.text) }}><Pencil className="size-3" /></button>
        <button className="grid size-7 place-items-center rounded hover:bg-[var(--widget-fill)]" aria-label={`删除记录：${entry.text}`} onClick={() => { if (editing === entry.id) reset(); onData({ ...data, entries: entries.filter((item) => item.id !== entry.id) }) }}><Trash2 className="size-3" /></button>
      </li>)}
    </ul>
  </div>
}
