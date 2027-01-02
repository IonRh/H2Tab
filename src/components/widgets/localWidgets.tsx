import { useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RotateCcw,
  Pencil,
  Trash2,
  Check,
} from 'lucide-react'
import { dailyQuote } from '../../lib/quote'
import { lunarText } from '../../lib/lunar'
import { CITIES, WEEK, WORK_DAYS, dateKey, daysUntil, text, type WidgetData } from '../../lib/widgets/preferences'
import { useWidgetNow } from './useWidgetNow'
import { durationText } from './TimerWidgets'

/* ================================================================
   这一组都是纯本地工具：不请求网络、不依赖任何接口。
   好处是永远不会因为某个 API 挂了或改协议而空白。
   ================================================================ */

interface Style {
  color: string
  subColor: string
  onWallpaper: boolean
  data?: WidgetData
}

/* ---------------------------------------------------------------- 时钟 */

export function ClockWidget({ color, subColor, data }: Style) {
  const now = useWidgetNow(data?.seconds === false ? 5000 : 1000)
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit',
    second: data?.seconds === false ? undefined : '2-digit', hourCycle: data?.format === '12' ? 'h12' : 'h23',
  }).format(now)
  return <div className="flex h-full flex-col items-center justify-center gap-0.5 [container-type:inline-size]">
    <time className="text-[clamp(0.75rem,16cqw,1.5rem)] font-semibold tabular-nums" style={{ color }}>{time}</time>
    {data?.showDate !== false && <span className="text-xs" style={{ color: subColor }}>{now.getMonth() + 1}月{now.getDate()}日 周{WEEK[now.getDay()]}</span>}
  </div>
}

/* ---------------------------------------------------------------- 日历 */

export function CalendarWidget({ color, subColor, data }: Style) {
  const today = useWidgetNow(5000)
  const sunday = data?.weekStart === 'sunday'
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() })

  const grid = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1)
    const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
    // 周一为一周起点：把周日的 0 映射成 7
    const lead = (first.getDay() + (sunday ? 0 : 6)) % 7
    const cells: (number | null)[] = Array(lead).fill(null)
    for (let d = 1; d <= daysInMonth; d++) cells.push(d)
    return cells
  }, [cursor, sunday])

  const shift = (delta: number) => {
    const m = cursor.m + delta
    if (m < 0) setCursor({ y: cursor.y - 1, m: 11 })
    else if (m > 11) setCursor({ y: cursor.y + 1, m: 0 })
    else setCursor({ y: cursor.y, m })
  }

  const isToday = (d: number) =>
    cursor.y === today.getFullYear() && cursor.m === today.getMonth() && d === today.getDate()

  return (
    <div className="h-full flex flex-col gap-1">
      <div className="flex items-center justify-between shrink-0">
        <button onClick={() => shift(-1)} className="grid size-7 place-items-center rounded hover:bg-[var(--widget-fill)]" aria-label="上个月">
          <ChevronLeft className="w-3 h-3" style={{ color }} />
        </button>
        <button title="返回本月" onClick={() => setCursor({ y: today.getFullYear(), m: today.getMonth() })} className="min-h-7 rounded px-1 text-xs hover:bg-[var(--widget-fill)]" style={{ color }}>
          {cursor.y}年{cursor.m + 1}月
        </button>
        <button onClick={() => shift(1)} className="grid size-7 place-items-center rounded hover:bg-[var(--widget-fill)]" aria-label="下个月">
          <ChevronRight className="w-3 h-3" style={{ color }} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-px text-center shrink-0">
        {[...(sunday ? WEEK : '一二三四五六日')].map((d) => (
          <span key={d} className="text-[8px]" style={{ color: subColor }}>
            {d}
          </span>
        ))}
      </div>

      <div
        className="grid grid-cols-7 gap-px flex-1 min-h-0"
        style={{ gridTemplateRows: `repeat(${Math.ceil(grid.length / 7)}, minmax(0, 1fr))` }}
      >
        {grid.map((d, i) => (
          <span
            key={i}
            className="flex min-h-4 flex-col items-center justify-center rounded-sm text-[10px] tabular-nums"
            aria-current={d && isToday(d) ? 'date' : undefined}
            style={{
              color: d ? color : 'transparent',
              background: d && isToday(d) ? 'rgba(128,128,128,0.3)' : 'transparent',
              fontWeight: d && isToday(d) ? 700 : 400,
            }}
          >
            {d ?? ''}
            {d && data?.lunar === true && <span className="text-[8px] leading-none" style={{ color: subColor }}>{lunarDay(new Date(cursor.y, cursor.m, d))}</span>}
          </span>
        ))}
      </div>
    </div>
  )
}

function lunarDay(date: Date) {
  try { return lunarText(date) } catch { return '' }
}

export function CountdownWidget({ color, subColor, data }: Style) {
  const date = text(data, 'date')
  const days = daysUntil(date, dateKey(useWidgetNow(5000)), data?.yearly === true)
  return <div className="countdown-box flex h-full flex-col items-center justify-center text-center" style={{ color }}>
    {days === null ? (
      <span className="text-xs" style={{ color: subColor }}>编辑组件以设置日期</span>
    ) : (
      <div className="countdown-inner flex w-full flex-col items-center justify-center gap-0 leading-none">
        <strong className="countdown-days font-semibold tabular-nums">{days === 0 ? '今天' : Math.abs(days)}</strong>
        <span className="countdown-meta tabular-nums" style={{ color: subColor }}>
          <span className="countdown-date">{date}</span>
          {days !== 0 && (
            <span className="countdown-state">
              {' · '}
              {days > 0 ? '剩余' : '已过'}
              {data?.yearly === true ? ' · 每年' : ''}
            </span>
          )}
        </span>
      </div>
    )}
  </div>
}

export function OffWorkWidget({ color, subColor, data }: Style) {
  const now = useWidgetNow(1000)
  const configured = text(data, 'endTime')
  const endTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(configured) ? configured : '18:00'
  const [hours = 18, minutes = 0] = endTime.split(':').map(Number)
  const target = new Date(now)
  target.setHours(hours, minutes, 0, 0)
  const days = Array.isArray(data?.workDays) ? data.workDays : WORK_DAYS
  const working = days.includes(now.getDay())
  const left = Math.max(0, Math.ceil((target.getTime() - now.getTime()) / 1000))
  return <div className="flex h-full flex-col items-center justify-center gap-1" style={{ color }}>
    <strong className="text-lg tabular-nums">{!working ? '今日休息' : left ? durationText(left, true) : '已下班'}</strong>
    {working && <span className="text-xs" style={{ color: subColor }}>{endTime} 下班</span>}
  </div>
}

/* ---------------------------------------------------------------- 便签 */

export function NoteWidget({
  color,
  subColor,
  data,
  onData,
}: Style & { data?: Record<string, unknown>; onData: (d: Record<string, unknown>) => void }) {
  return (
    <textarea
      aria-label="便签正文"
      value={text(data, 'text')}
      onChange={(e) => onData({ ...data, text: e.target.value })}
      onPointerDown={(e) => e.stopPropagation()}
      placeholder="随手记点什么…"
      /*
        placeholder 必须显式指定颜色：浏览器默认是极淡的灰，
        在强制浅色卡（白底）上几乎看不见，用户会以为这是个空白块。
        ::placeholder 不能走内联 style，只能塞一个 style 标签或者用 CSS 变量。
        这里用 data 属性 + CSS 规则最省事（见 index.css 的 .widget-note）。
      */
      className="widget-note w-full h-full resize-none bg-transparent outline-none text-[11px] leading-relaxed"
      style={{ color, ['--widget-sub' as string]: subColor }}
      spellCheck={false}
    />
  )
}

/* ---------------------------------------------------------------- 待办 */

interface TodoItem {
  id: string
  text: string
  done: boolean
}

export function TodoWidget({
  color,
  subColor,
  data,
  onData,
}: Style & { data?: Record<string, unknown>; onData: (d: Record<string, unknown>) => void }) {
  const items = Array.isArray(data?.items) ? data.items as TodoItem[] : []
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string>()
  const commit = (next: TodoItem[]) => onData({ ...data, items: next })
  const save = () => {
    const value = draft.trim()
    if (!value) return
    commit(editing ? items.map((item) => item.id === editing ? { ...item, text: value } : item) : [...items, { id: crypto.randomUUID(), text: value, done: false }])
    setDraft('')
    setEditing(undefined)
  }
  const visible = data?.hideDone === true ? items.filter((item) => !item.done) : items
  return <div className="flex h-full flex-col gap-1" style={{ color }}>
    <div className="flex shrink-0 gap-1">
      <input aria-label={editing ? '修改待办' : '新待办'} value={draft} placeholder={editing ? '修改待办…' : '添加待办…'} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); save() } else if (e.key === 'Escape') { setEditing(undefined); setDraft('') } }}
        className="widget-field min-w-0 flex-1 rounded bg-[var(--widget-fill)] px-2 text-xs" style={{ '--widget-sub': subColor } as React.CSSProperties} />
      <button onClick={save} disabled={!draft.trim()} aria-label={editing ? '保存待办' : '添加待办'} className="grid size-8 place-items-center rounded bg-[var(--widget-fill)] disabled:opacity-50">{editing ? <Check className="size-4" /> : <Plus className="size-4" />}</button>
    </div>
    {editing && <button onClick={() => { setEditing(undefined); setDraft('') }} className="self-start text-xs underline">取消修改</button>}
    <ul className="min-h-0 flex-1 overflow-auto">
      {!visible.length && <li className="text-xs" style={{ color: subColor }}>{items.length ? '待办已全部完成' : '还没有待办'}</li>}
      {visible.map((item) => <li key={item.id} className="flex min-w-0 items-center gap-1">
        <label className="flex min-w-0 flex-1 items-center gap-1 py-1 text-xs"><input type="checkbox" checked={item.done} onChange={() => commit(items.map((x) => x.id === item.id ? { ...x, done: !x.done } : x))} /><span className={`break-all ${item.done ? 'line-through' : ''}`}>{item.text}</span></label>
        <button aria-label={`编辑待办：${item.text}`} onClick={() => { setEditing(item.id); setDraft(item.text) }} className="grid size-7 shrink-0 place-items-center rounded hover:bg-[var(--widget-fill)]"><Pencil className="size-3" /></button>
        <button aria-label={`删除待办：${item.text}`} onClick={() => { if (editing === item.id) { setEditing(undefined); setDraft('') } commit(items.filter((x) => x.id !== item.id)) }} className="grid size-7 shrink-0 place-items-center rounded hover:bg-[var(--widget-fill)]"><Trash2 className="size-3" /></button>
      </li>)}
    </ul>
    {items.length > 0 && <span className="text-[10px]" style={{ color: subColor }}>剩 {items.filter((item) => !item.done).length} / {items.length} 项</span>}
  </div>
}

/* ---------------------------------------------------------------- 习惯打卡 */

export function HabitWidget({ color, subColor, data, onData }: Style & { onData: (d: WidgetData) => void }) {
  const days = new Set(Array.isArray(data?.days) ? data.days : [])
  const today = dateKey(useWidgetNow(5000))
  const date = new Date(`${today}T12:00:00`)
  const checked = days.has(today)
  const cursor = new Date(date)
  if (!checked) cursor.setDate(cursor.getDate() - 1)
  let streak = 0
  while (days.has(dateKey(cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(date)
    day.setDate(day.getDate() - (6 - i))
    return { key: dateKey(day), label: WEEK[day.getDay()] }
  })
  return <div className="flex min-h-full flex-col items-center justify-center gap-1" style={{ color }}>
    <strong className="text-sm tabular-nums">连续 {streak} 天</strong>
    <div className="flex flex-wrap justify-center gap-0.5" aria-label="最近七天">
      {week.map((day) => <span key={day.key} aria-label={`${day.key} ${days.has(day.key) ? '已打卡' : '未打卡'}`} title={`${day.key} ${days.has(day.key) ? '已打卡' : '未打卡'}`} className="grid min-w-3 place-items-center rounded bg-[var(--widget-fill)] px-0.5 text-[9px]" style={{ color: day.key === today ? color : subColor }}>{days.has(day.key) ? <Check className="size-3" /> : day.label}</span>)}
    </div>
    <button aria-pressed={checked} onClick={() => { if (checked) days.delete(today); else days.add(today); onData({ ...data, days: [...days] }) }} className="min-h-8 rounded-lg bg-[var(--widget-fill)] px-2 text-xs">{checked ? '已打卡 · 撤销' : '今日打卡'}</button>
  </div>
}

/* ---------------------------------------------------------------- 世界时钟 */

export function WorldClockWidget({ color, subColor, data }: Style) {
  const now = useWidgetNow(5000)
  const selected = Array.isArray(data?.zones) ? data.zones : CITIES.slice(0, 3).map((x) => x[1])
  const zones = CITIES.filter(([, tz]) => selected.includes(tz))
  return <div className="flex flex-col gap-0.5" style={{ color }}>
    {!zones.length && <span className="text-xs" style={{ color: subColor }}>编辑组件以添加城市</span>}
    {zones.map(([name, tz]) => {
      const format = new Intl.DateTimeFormat('zh-CN', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: data?.format === '12' ? 'h12' : 'h23' })
      return <div key={tz} className="flex items-center justify-between gap-1 text-xs"><span style={{ color: subColor }}>{name}</span><time className="tabular-nums">{format.format(now)}</time></div>
    })}
  </div>
}

export function QuoteWidget({ color, subColor, data }: Style) {
  const now = useWidgetNow(5000)
  const custom = text(data, 'text').trim()
  const lunar = data?.lunar === false ? '' : lunarDay(now)
  const [pick, setPick] = useState({ day: '', offset: 0 })
  const today = dateKey(now)
  const offset = pick.day === today ? pick.offset : 0
  const date = new Date(now)
  date.setDate(date.getDate() + offset)
  const quote = custom ? { text: custom, from: text(data, 'author') } : dailyQuote(date)
  return <div className="flex min-h-full flex-col justify-center gap-1" style={{ color }}>
    <blockquote className="break-words text-xs">{quote.text}</blockquote>
    <div className="flex items-center gap-1 text-[10px]" style={{ color: subColor }}>
      <span className="flex-1">{[quote.from, lunar].filter(Boolean).join(' · ')}</span>
      {!custom && <button aria-label="换一句格言" title="换一句格言" onClick={() => setPick({ day: today, offset: offset + 1 })} className="grid size-7 shrink-0 place-items-center rounded bg-[var(--widget-fill)]"><RotateCcw className="size-3" /></button>}
    </div>
  </div>
}

export function TextWidget({ color, subColor, data }: Style) {
  const content = text(data, 'text')
  const align = data?.align === 'left' ? 'left' : data?.align === 'right' ? 'right' : 'center'
  return <div className="flex min-h-full items-center" style={{ color: content ? color : subColor }}>
    <p className={`w-full whitespace-pre-wrap break-words ${data?.size === 'large' ? 'text-lg font-semibold' : 'text-sm'}`} style={{ textAlign: align }}>{content || '编辑组件以填写文字'}</p>
  </div>
}
