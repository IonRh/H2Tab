import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Play,
  Pause,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Check,
} from 'lucide-react'
import { dailyQuote } from '../../lib/quote'
import { lunarText } from '../../lib/lunar'

/* ================================================================
   这一组都是纯本地工具：不请求网络、不依赖任何接口。
   好处是永远不会因为某个 API 挂了或改协议而空白。
   ================================================================ */

interface Style {
  color: string
  subColor: string
  onWallpaper: boolean
}

/* ---------------------------------------------------------------- 时钟 */

export function ClockWidget({ color, subColor }: Style) {
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    // 对齐到秒边界再起步，否则每秒的跳动会看起来很碎
    const tick = () => setNow(new Date())
    const t = window.setInterval(tick, 1000)
    return () => window.clearInterval(t)
  }, [])

  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const ss = String(now.getSeconds()).padStart(2, '0')

  return (
    <div className="h-full w-full flex flex-col items-center justify-center gap-0.5 [container-type:inline-size]">
      <span className="text-[clamp(0.75rem,21cqw,1.5rem)] font-semibold tabular-nums leading-none" style={{ color }}>
        {hh}:{mm}:{ss}
      </span>
      <span className="text-[10px]" style={{ color: subColor }}>
        {now.getMonth() + 1}月{now.getDate()}日 周{'日一二三四五六'[now.getDay()]}
      </span>
    </div>
  )
}

/* ---------------------------------------------------------------- 日历 */

export function CalendarWidget({ color, subColor }: Style) {
  const today = new Date()
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() })

  const grid = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1)
    const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
    // 周一为一周起点：把周日的 0 映射成 7
    const lead = (first.getDay() + 6) % 7
    const cells: (number | null)[] = Array(lead).fill(null)
    for (let d = 1; d <= daysInMonth; d++) cells.push(d)
    return cells
  }, [cursor])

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
        <button onClick={() => shift(-1)} className="p-0.5 opacity-50 hover:opacity-100">
          <ChevronLeft className="w-3 h-3" style={{ color }} />
        </button>
        <span className="text-[10px] font-medium" style={{ color }}>
          {cursor.y}年{cursor.m + 1}月
        </span>
        <button onClick={() => shift(1)} className="p-0.5 opacity-50 hover:opacity-100">
          <ChevronRight className="w-3 h-3" style={{ color }} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-px text-center shrink-0">
        {['一', '二', '三', '四', '五', '六', '日'].map((d) => (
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
            className="text-[9px] flex items-center justify-center rounded-sm tabular-nums"
            style={{
              color: d ? color : 'transparent',
              background: d && isToday(d) ? 'rgba(128,128,128,0.3)' : 'transparent',
              fontWeight: d && isToday(d) ? 700 : 400,
            }}
          >
            {d ?? ''}
          </span>
        ))}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- 倒数日 */

export function CountdownWidget({
  color,
  subColor,
  data,
  onData,
}: Style & { data?: Record<string, unknown>; onData: (d: Record<string, unknown>) => void }) {
  const [title, setTitle] = useState((data?.title as string) ?? '')
  const [date, setDate] = useState((data?.date as string) ?? '')
  const [editing, setEditing] = useState(!data?.date)

  const days = useMemo(() => {
    if (!date) return null
    const target = new Date(date + 'T00:00:00')
    if (Number.isNaN(target.getTime())) return null
    const t = new Date()
    t.setHours(0, 0, 0, 0)
    return Math.round((target.getTime() - t.getTime()) / 86400000)
  }, [date])

  if (editing || days === null) {
    return (
      <div className="h-full flex flex-col gap-1 justify-center">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="事件名称"
          className="w-full px-1.5 py-1 rounded text-[10px] bg-transparent outline-none"
          style={{ color, border: `1px solid ${subColor}55` }}
        />
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="w-full px-1.5 py-1 rounded text-[10px] bg-transparent outline-none"
          style={{ color, border: `1px solid ${subColor}55` }}
        />
        <button
          onClick={() => {
            if (!date) return
            onData({ title, date })
            setEditing(false)
          }}
          disabled={!date}
          className="py-1 rounded text-[10px] disabled:opacity-40"
          style={{ background: 'rgba(128,128,128,0.2)', color }}
        >
          保存
        </button>
      </div>
    )
  }

  const label = days === 0 ? '就是今天' : days > 0 ? '还有' : '已过'

  return (
    <button
      onClick={() => setEditing(true)}
      className="w-full h-full flex flex-col items-center justify-center gap-0.5"
      title="点击修改"
    >
      <span className="text-[10px] truncate max-w-full" style={{ color: subColor }}>
        {title || '倒数日'}
      </span>
      <span className="text-[clamp(0.75rem,21cqw,1.5rem)] font-semibold tabular-nums leading-none" style={{ color }}>
        {days === 0 ? '🎉' : Math.abs(days)}
      </span>
      <span className="text-[9px]" style={{ color: subColor }}>
        {label} {days === 0 ? '' : '天'}
      </span>
    </button>
  )
}

/* ---------------------------------------------------------------- 下班倒计时 */

export function OffWorkWidget({ color, subColor }: Style) {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(t)
  }, [])

  // 默认 18:00 下班；周末显示「休息」
  const OFF_HOUR = 18
  const end = new Date(now)
  end.setHours(OFF_HOUR, 0, 0, 0)

  const weekend = now.getDay() === 0 || now.getDay() === 6
  const diff = Math.max(0, end.getTime() - now.getTime())
  const h = Math.floor(diff / 3600000)
  const m = Math.floor((diff % 3600000) / 60000)
  const s = Math.floor((diff % 60000) / 1000)

  return (
    <div className="h-full flex flex-col items-center justify-center gap-0.5">
      <span className="text-[10px]" style={{ color: subColor }}>
        {weekend ? '今天周末' : diff === 0 ? '已下班' : '距离下班'}
      </span>
      <span className="text-xl font-semibold tabular-nums leading-none" style={{ color }}>
        {weekend || diff === 0
          ? '—'
          : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`}
      </span>
      <span className="text-[9px]" style={{ color: subColor }}>
        {OFF_HOUR}:00 下班
      </span>
    </div>
  )
}

/* ---------------------------------------------------------------- 番茄钟 */

export function PomodoroWidget({ color, subColor }: Style) {
  const DURATION = 25 * 60
  const [left, setLeft] = useState(DURATION)
  const [running, setRunning] = useState(false)
  const timer = useRef<number>()

  useEffect(() => {
    if (!running) return
    timer.current = window.setInterval(() => {
      setLeft((v) => {
        if (v <= 1) {
          setRunning(false)
          return 0
        }
        return v - 1
      })
    }, 1000)
    return () => window.clearInterval(timer.current)
  }, [running])

  const mm = String(Math.floor(left / 60)).padStart(2, '0')
  const ss = String(left % 60).padStart(2, '0')
  const pct = 1 - left / DURATION

  return (
    <div className="h-full flex flex-col items-center justify-center gap-1">
      <span className="text-xl font-semibold tabular-nums leading-none" style={{ color }}>
        {mm}:{ss}
      </span>
      <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: `${subColor}44` }}>
        <div className="h-full transition-all duration-300" style={{ width: `${pct * 100}%`, background: color }} />
      </div>
      <div className="flex items-center gap-1">
        <button
          onClick={() => setRunning((v) => !v)}
          disabled={left === 0}
          className="p-0.5 opacity-70 hover:opacity-100 disabled:opacity-30"
        >
          {running ? <Pause className="w-3 h-3" style={{ color }} /> : <Play className="w-3 h-3" style={{ color }} />}
        </button>
        <button
          onClick={() => {
            setRunning(false)
            setLeft(DURATION)
          }}
          className="p-0.5 opacity-50 hover:opacity-100"
        >
          <RotateCcw className="w-3 h-3" style={{ color }} />
        </button>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- 计时器 */

export function TimerWidget({ color, subColor }: Style) {
  // 与番茄钟的区别：这个是往上数，用来记录「已经花了多久」
  const [elapsed, setElapsed] = useState(0)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    if (!running) return
    const t = window.setInterval(() => setElapsed((v) => v + 1), 1000)
    return () => window.clearInterval(t)
  }, [running])

  const h = Math.floor(elapsed / 3600)
  const m = Math.floor((elapsed % 3600) / 60)
  const s = elapsed % 60

  return (
    <div className="h-full flex flex-col items-center justify-center gap-1">
      <span className="text-xl font-semibold tabular-nums leading-none" style={{ color }}>
        {h > 0 && `${String(h).padStart(2, '0')}:`}
        {String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => setRunning((v) => !v)}
          className="p-0.5 opacity-70 hover:opacity-100"
        >
          {running ? <Pause className="w-3 h-3" style={{ color }} /> : <Play className="w-3 h-3" style={{ color }} />}
        </button>
        <button
          onClick={() => {
            setRunning(false)
            setElapsed(0)
          }}
          className="p-0.5 opacity-50 hover:opacity-100"
        >
          <RotateCcw className="w-3 h-3" style={{ color }} />
        </button>
      </div>
      <span className="text-[9px]" style={{ color: subColor }}>
        正计时
      </span>
    </div>
  )
}

/* ---------------------------------------------------------------- 便签 */

export function NoteWidget({
  color,
  subColor,
  data,
  onData,
}: Style & { data?: Record<string, unknown>; onData: (d: Record<string, unknown>) => void }) {
  const [text, setText] = useState((data?.text as string) ?? '')
  const saved = useRef(text)

  // 停止输入 500ms 后才落盘，避免每敲一个字写一次存储
  useEffect(() => {
    if (text === saved.current) return
    const t = window.setTimeout(() => {
      onData({ text })
      saved.current = text
    }, 500)
    return () => window.clearTimeout(t)
  }, [text, onData])

  return (
    <textarea
      value={text}
      onChange={(e) => setText(e.target.value)}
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
  const items = (data?.items as TodoItem[]) ?? []
  const [draft, setDraft] = useState('')

  const commit = (next: TodoItem[]) => onData({ items: next })

  const add = () => {
    const t = draft.trim()
    if (!t) return
    commit([...items, { id: crypto.randomUUID(), text: t, done: false }])
    setDraft('')
  }

  const left = items.filter((i) => !i.done).length

  return (
    <div className="h-full flex flex-col gap-1">
      <div className="flex items-center gap-1 shrink-0">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          placeholder="加一项…"
          className="widget-field flex-1 min-w-0 bg-transparent outline-none text-[10px] px-1 py-0.5 rounded"
          style={{ color, border: `1px solid ${subColor}44`, ['--widget-sub' as string]: subColor }}
        />
        <button onClick={add} className="p-0.5 opacity-60 hover:opacity-100 shrink-0">
          <Plus className="w-3 h-3" style={{ color }} />
        </button>
      </div>

      <ul className="flex-1 min-h-0 overflow-auto flex flex-col gap-0.5">
        {items.length === 0 && (
          <li className="text-[9px] py-1" style={{ color: subColor }}>
            还没有待办
          </li>
        )}
        {items.map((it) => (
          <li key={it.id} className="flex items-center gap-1 group/todo">
            <button
              onClick={() => commit(items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))}
              className="shrink-0 w-3 h-3 rounded-sm flex items-center justify-center"
              style={{ border: `1px solid ${subColor}`, background: it.done ? color : 'transparent' }}
            >
              {it.done && <Check className="w-2 h-2" style={{ color: 'var(--background, #000)' }} />}
            </button>
            <span
              className="text-[10px] flex-1 truncate"
              style={{ color, opacity: it.done ? 0.4 : 1, textDecoration: it.done ? 'line-through' : 'none' }}
            >
              {it.text}
            </span>
            <button
              onClick={() => commit(items.filter((x) => x.id !== it.id))}
              className="shrink-0 opacity-0 group-hover/todo:opacity-50 hover:!opacity-100"
            >
              <Trash2 className="w-2.5 h-2.5" style={{ color }} />
            </button>
          </li>
        ))}
      </ul>

      {items.length > 0 && (
        <span className="text-[9px] shrink-0" style={{ color: subColor }}>
          剩 {left} 项
        </span>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- 习惯打卡 */

interface HabitState {
  /** 最近打卡的日期，YYYY-MM-DD */
  days: string[]
}

const todayKey = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function HabitWidget({
  color,
  subColor,
  data,
  onData,
}: Style & { data?: Record<string, unknown>; onData: (d: Record<string, unknown>) => void }) {
  const state = (data as unknown as HabitState) ?? { days: [] }
  const days = state.days ?? []
  const today = todayKey()
  const checked = days.includes(today)

  /** 连续天数：从今天往回数，遇到断档就停 */
  const streak = useMemo(() => {
    const set = new Set(days)
    let n = 0
    const d = new Date()
    // 今天没打卡时从昨天开始算，这样白天看连续天数不会突然归零
    if (!set.has(todayKey())) d.setDate(d.getDate() - 1)
    for (;;) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      if (!set.has(key)) break
      n++
      d.setDate(d.getDate() - 1)
    }
    return n
  }, [days])

  const toggle = () => {
    onData({ days: checked ? days.filter((x) => x !== today) : [...days, today] })
  }

  // 最近 7 天的小方块
  const week = useMemo(() => {
    const set = new Set(days)
    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date()
      d.setDate(d.getDate() - (6 - i))
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      return { key, hit: set.has(key), label: '日一二三四五六'[d.getDay()] }
    })
  }, [days])

  return (
    <button onClick={toggle} className="w-full h-full flex flex-col items-center justify-center gap-1">
      <span className="text-xl font-semibold tabular-nums leading-none" style={{ color }}>
        {streak}
        <span className="text-[10px] font-normal ml-0.5" style={{ color: subColor }}>
          天
        </span>
      </span>
      <div className="flex gap-0.5">
        {week.map((w) => (
          <span
            key={w.key}
            className="w-2.5 h-2.5 rounded-[2px]"
            style={{
              background: w.hit ? color : `${subColor}33`,
              outline: w.key === today ? `1px solid ${color}` : 'none',
              outlineOffset: 1,
            }}
          />
        ))}
      </div>
      <span className="text-[9px]" style={{ color: subColor }}>
        {checked ? '今天已打卡' : '点一下打卡'}
      </span>
    </button>
  )
}

/* ---------------------------------------------------------------- 世界时钟 */

const ZONES = [
  { label: '北京', tz: 'Asia/Shanghai' },
  { label: '纽约', tz: 'America/New_York' },
  { label: '伦敦', tz: 'Europe/London' },
]

export function WorldClockWidget({ color, subColor }: Style) {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(t)
  }, [])

  const fmt = (tz: string) => {
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(now)
    } catch {
      return '--:--'
    }
  }

  return (
    <div className="h-full flex flex-col justify-center gap-1">
      {ZONES.map((z) => (
        <div key={z.tz} className="flex items-center justify-between">
          <span className="text-[10px]" style={{ color: subColor }}>
            {z.label}
          </span>
          <span className="text-[11px] font-medium tabular-nums" style={{ color }}>
            {fmt(z.tz)}
          </span>
        </div>
      ))}
    </div>
  )
}

/* ---------------------------------------------------------------- 格言 */

export function QuoteWidget({ color, subColor }: Style) {
  const q = useMemo(() => dailyQuote(), [])
  const lunar = useMemo(() => {
    try {
      return lunarText(new Date())
    } catch {
      return ''
    }
  }, [])

  return (
    <div className="h-full flex flex-col justify-center gap-1">
      <span className="text-[10px] leading-relaxed line-clamp-3" style={{ color }}>
        {q.text}
      </span>
      <span className="text-[9px]" style={{ color: subColor }}>
        — {q.from}
        {lunar && <span className="ml-1 opacity-60">· {lunar}</span>}
      </span>
    </div>
  )
}
