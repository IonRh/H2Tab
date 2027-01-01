import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Clock,
  TrendingUp,
  BarChart3,
  RefreshCw,
  CalendarDays,
  Timer,
  Play,
  Pause,
  RotateCcw,
  Calendar,
  Briefcase,
  StickyNote,
  ListTodo,
  Flame,
  Globe,
  Quote,
  BookmarkPlus,
} from 'lucide-react'
import type { WidgetState, WidgetType, Bookmark } from '../../lib/types'
import { useWidgetData } from '../../lib/widgets/useWidgetData'
import { useFavicon } from '../../lib/hooks/useFavicon'
import * as Local from './localWidgets'
import { BookmarkManagerTile } from './BookmarkManagerTile'

/**
 * 卡片配色。
 *
 * 只靠 onWallpaper 一个布尔值不够：强制浅色卡在深色主题下也需要深色文字，
 * 而「有壁纸」和「深色主题」是两件事。所以外壳把算好的颜色直接传下来，
 * 卡片内部不再自己猜。
 */
export interface WidgetColors {
  text: string
  sub: string
  divider: string
  /** 低对比度的填充块（进度条底、按钮底），跟随卡片底色 */
  fill: string
}

interface Props {
  widget: WidgetState
  bookmarks: Bookmark[]
  onOpen: (url: string) => void
  onWallpaper: boolean
  /** 由外壳算好的配色，缺省时按 onWallpaper 推断 */
  colors?: WidgetColors
  onSync?: () => void
  syncing?: boolean
  /** 倒数日这类组件改了自己的数据后，交回外层持久化 */
  onDataChange?: (data: Record<string, unknown>) => void
  /** 把一条浏览器书签收进 H2Tab */
  onAdd?: (b: Bookmark) => Promise<void>
  /** 打开添加书签对话框 */
  onManualAdd?: () => void
  /** 「书签管理」组件用：打开管理面板 */
  onOpenManager?: () => void
  /** 浏览器书签总数 */
  captureTotal?: number
  /** 还没收进 H2Tab 的个数 */
  capturePending?: number
}

const TITLES: Record<WidgetType, string> = {
  recent: '最近访问',
  top: '最常访问',
  stats: '书签概览',
  sync: '同步状态',
  capture: '书签管理',
  clock: '时钟',
  calendar: '日历',
  countdown: '倒数日',
  offwork: '下班倒计时',
  pomodoro: '番茄钟',
  timer: '计时器',
  note: '便签',
  todo: '待办',
  habit: '习惯打卡',
  worldclock: '世界时钟',
  quote: '每日格言',
}

const ICONS: Record<WidgetType, React.ComponentType<{ className?: string }>> = {
  recent: Clock,
  top: TrendingUp,
  stats: BarChart3,
  sync: RefreshCw,
  capture: BookmarkPlus,
  clock: Clock,
  calendar: Calendar,
  countdown: CalendarDays,
  offwork: Briefcase,
  pomodoro: Timer,
  timer: Timer,
  note: StickyNote,
  todo: ListTodo,
  habit: Flame,
  worldclock: Globe,
  quote: Quote,
}

/** 各类型对应的图标 */
export const WIDGET_TITLES = TITLES
export const WIDGET_ICONS = ICONS

/**
 * 小组件卡片外壳。
 * 只负责标题栏和玻璃底，内容由各类型的子组件填。
 */
export function WidgetCard({
  widget,
  bookmarks,
  onOpen,
  onWallpaper,
  colors,
  onSync,
  syncing,
  onDataChange,
  onAdd,
  onManualAdd,
  onOpenManager,
  captureTotal,
  capturePending,
  onCollapse,
}: Props & { onCollapse?: () => void }) {
  const Icon = ICONS[widget.type]
  const title = TITLES[widget.type]

  // 外壳给了配色就用它，没给才退回按 onWallpaper 推断（旧调用点兼容）
  const titleColor = colors?.text ?? (onWallpaper ? 'rgba(255,255,255,0.92)' : 'var(--foreground)')
  const subColor = colors?.sub ?? (onWallpaper ? 'rgba(255,255,255,0.6)' : 'var(--muted-foreground)')
  const divider = colors?.divider ?? (onWallpaper ? 'rgba(255,255,255,0.16)' : 'var(--border)')

  /*
    填充色走 CSS 变量往下发。
    卡片内十几个子组件各要一小块低对比底色（进度条槽、字母兜底、按钮底），
    逐个加 prop 会污染所有签名；变量让最外层一次设定、里面直接 var()。
    未指定时回落到主题的 --muted，保持原有观感。
  */
  const palette = { '--widget-fill': colors?.fill ?? 'var(--muted)' } as React.CSSProperties

  /*
    「书签管理」不走标题栏外壳：它本身就是一张完整的入口卡（自带图标和文案），
    再套一层「书签管理」标题条会把它压扁，还重复了一遍名字。
    玻璃底也不需要——卡片自己有背景。
  */
  if (widget.type === 'capture') {
    return (
      <div className="h-full" style={palette}>
        <WidgetBody
          widget={widget}
          bookmarks={bookmarks}
          onOpen={onOpen}
          onWallpaper={onWallpaper}
          colors={colors}
          onSync={onSync}
          syncing={syncing}
          onDataChange={onDataChange}
          onOpenManager={onOpenManager}
          captureTotal={captureTotal}
          capturePending={capturePending}
        />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden" style={palette}>
      {/*
        标题条整条作为拖拽把手。
        不能让「整张卡片可拖」：卡片内容几乎全是按钮（书签行、同步按钮），
        指针一落到按钮上就得让位给点击，可拖区域会碎成一堆缝隙，
        实际很难拖起来。
      */}
      <div
        data-widget-handle
        className="flex items-center gap-1.5 px-3 py-2 shrink-0 select-none"
        style={{ borderBottom: `1px solid ${divider}`, cursor: 'grab' }}
      >
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span className="text-[11px] font-medium truncate" style={{ color: titleColor }}>
          {title}
        </span>
        {onCollapse && (
          <button
            onClick={onCollapse}
            className="ml-auto text-[10px] px-1 rounded opacity-50 hover:opacity-100 transition-opacity shrink-0"
            style={{ color: subColor }}
            title="折叠"
          >
            ⌃
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-3 py-2">
        <WidgetBody
          widget={widget}
          bookmarks={bookmarks}
          onOpen={onOpen}
          onWallpaper={onWallpaper}
          colors={colors}
          onSync={onSync}
          syncing={syncing}
          onDataChange={onDataChange}
          onAdd={onAdd}
          onManualAdd={onManualAdd}
          onOpenManager={onOpenManager}
          captureTotal={captureTotal}
          capturePending={capturePending}
        />
      </div>
    </div>
  )
}

function WidgetBody({
  widget,
  bookmarks,
  onOpen,
  onWallpaper,
  colors,
  onSync,
  syncing,
  onDataChange,
  onOpenManager,
  captureTotal,
  capturePending,
}: Props) {
  const data = useWidgetData(bookmarks)
  // 优先用外壳算好的配色；没有才按 onWallpaper 兜底
  const subColor = colors?.sub ?? (onWallpaper ? 'rgba(255,255,255,0.6)' : 'var(--muted-foreground)')
  const textColor = colors?.text ?? (onWallpaper ? 'rgba(255,255,255,0.95)' : 'var(--foreground)')
  /*
    填充色走 CSS 变量往下发。
    卡片内十几个子组件各要一小块低对比底色（进度条槽、字母兜底、按钮底），
    逐个加 prop 会污染所有签名；变量让最外层一次设定、里面直接 var()。
  */
  switch (widget.type) {
    case 'recent':
      if (data.recent.length === 0)
        return <Empty text="还没有打开过的书签" color={subColor} />
      return (
        <ul className="flex flex-col gap-1">
          {data.recent.map((it) => (
            <li key={it.id}>
              <button
                onClick={() => onOpen(it.url)}
                className="w-full flex items-center gap-2 py-1 rounded transition-opacity hover:opacity-75 text-left"
              >
                <MiniIcon url={it.url} stored={it.favicon} title={it.title} />
                <span className="text-[11px] truncate flex-1" style={{ color: textColor }}>
                  {it.title}
                </span>
                <span className="text-[10px] shrink-0" style={{ color: subColor }}>
                  {it.when}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )

    case 'top':
      if (data.top.length === 0)
        return <Empty text="还没有点击记录" color={subColor} />
      return (
        <ul className="flex flex-col gap-1">
          {data.top.map((it, i) => (
            <li key={it.id}>
              <button
                onClick={() => onOpen(it.url)}
                className="w-full flex items-center gap-2 py-1 rounded transition-opacity hover:opacity-75 text-left"
              >
                <span
                  className="text-[10px] w-3 shrink-0 tabular-nums"
                  style={{ color: subColor }}
                >
                  {i + 1}
                </span>
                <MiniIcon url={it.url} stored={it.favicon} title={it.title} />
                <span className="text-[11px] truncate flex-1" style={{ color: textColor }}>
                  {it.title}
                </span>
                <span className="text-[10px] shrink-0 tabular-nums" style={{ color: subColor }}>
                  {it.count}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )

    case 'stats': {
      const s = data.stats
      return (
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
          <Stat label="书签" value={s.total} color={textColor} sub={subColor} />
          <Stat label="标签" value={s.tags} color={textColor} sub={subColor} />
          <Stat label="本周新增" value={s.addedThisWeek} color={textColor} sub={subColor} />
          <Stat label="未分类" value={s.untagged} color={textColor} sub={subColor} />
        </div>
      )
    }

    case 'sync': {
      const s = data.sync
      if (!s.enabled)
        return <Empty text="同步未启用" color={subColor} />
      return (
        <div className="flex flex-col gap-1.5 text-[11px]">
          <div className="flex items-center justify-between">
            <span style={{ color: subColor }}>上次同步</span>
            <span style={{ color: textColor }}>{s.lastSyncText || '从未'}</span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: subColor }}>状态</span>
            <span
              style={{
                color:
                  s.status === 'error'
                    ? '#f87171'
                    : s.status === 'ok'
                      ? '#4ade80'
                      : textColor,
              }}
            >
              {s.status === 'error' ? '失败' : s.status === 'ok' ? '正常' : '未知'}
            </span>
          </div>
          {s.error && (
            <div
              className="text-[10px] truncate"
              style={{ color: '#f87171' }}
              title={s.error}
            >
              {s.error}
            </div>
          )}
          {onSync && (
            <button
              onClick={onSync}
              disabled={syncing}
              className="mt-1 flex items-center justify-center gap-1 py-1 rounded transition-opacity hover:opacity-80 disabled:opacity-50"
              style={{
                background: 'var(--widget-fill, var(--secondary))',
                color: textColor,
              }}
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? '同步中…' : '立即同步'}
            </button>
          )}
        </div>
      )
    }

    case 'capture':
      // 浏览器书签的完整管理交给弹层，卡片只做入口。
      // 数据由外层（App）查好传进来，避免每张卡片各自读一遍书签树。
      // 这里不包任何 padding：入口卡要铺满整个格子。
      return (
        <BookmarkManagerTile
          total={captureTotal ?? 0}
          pending={capturePending ?? 0}
          onOpen={() => onOpenManager?.()}
          onWallpaper={onWallpaper}
          colors={colors}
        />
      )

    case 'countdown':
      return (
        <CountdownBody
          widget={widget}
          color={textColor}
          subColor={subColor}
          onDataChange={onDataChange}
        />
      )

    case 'pomodoro':
      return <PomodoroBody color={textColor} subColor={subColor} onWallpaper={onWallpaper} />

    /* ---- 以下为纯本地工具，见 localWidgets.tsx ---- */
    case 'clock':
      return <Local.ClockWidget color={textColor} subColor={subColor} onWallpaper={onWallpaper} />

    case 'calendar':
      return <Local.CalendarWidget color={textColor} subColor={subColor} onWallpaper={onWallpaper} />

    case 'offwork':
      return <Local.OffWorkWidget color={textColor} subColor={subColor} onWallpaper={onWallpaper} />

    case 'timer':
      return <Local.TimerWidget color={textColor} subColor={subColor} onWallpaper={onWallpaper} />

    case 'worldclock':
      return <Local.WorldClockWidget color={textColor} subColor={subColor} onWallpaper={onWallpaper} />

    case 'quote':
      return <Local.QuoteWidget color={textColor} subColor={subColor} onWallpaper={onWallpaper} />

    case 'note':
      return (
        <Local.NoteWidget
          color={textColor}
          subColor={subColor}
          onWallpaper={onWallpaper}
          data={widget.data}
          onData={(d) => onDataChange?.(d)}
        />
      )


    case 'todo':
      return (
        <Local.TodoWidget
          color={textColor}
          subColor={subColor}
          onWallpaper={onWallpaper}
          data={widget.data}
          onData={(d) => onDataChange?.(d)}
        />
      )

    case 'habit':
      return (
        <Local.HabitWidget
          color={textColor}
          subColor={subColor}
          onWallpaper={onWallpaper}
          data={widget.data}
          onData={(d) => onDataChange?.(d)}
        />
      )

    default:
      return null
  }
}

/* ---------------------------------------------------------------- 子块 */

function Stat({
  label,
  value,
  color,
  sub,
}: {
  label: string
  value: number
  color: string
  sub: string
}) {
  return (
    <div className="flex flex-col">
      <span className="text-lg font-semibold leading-tight tabular-nums" style={{ color }}>
        {value}
      </span>
      <span className="text-[10px]" style={{ color: sub }}>
        {label}
      </span>
    </div>
  )
}

function Empty({ text, color }: { text: string; color: string }) {
  return (
    <div className="h-full flex items-center justify-center text-[10px] py-3" style={{ color }}>
      {text}
    </div>
  )
}

/** 小组件里的小图标，复用统一的 favicon 回退逻辑 */
function MiniIcon({ url, stored, title }: { url: string; stored?: string; title: string }) {
  const icon = useFavicon({ stored, url, size: 32 })
  if (!icon.src) {
    return (
      <span
        className="w-3.5 h-3.5 rounded-sm shrink-0 flex items-center justify-center text-[8px] font-semibold"
        style={{ background: 'rgba(128,128,128,0.25)' }}
      >
        {(Array.from(title)[0] ?? '?').toUpperCase()}
      </span>
    )
  }
  return (
    <img
      key={icon.src}
      src={icon.src}
      alt=""
      className="w-3.5 h-3.5 rounded-sm object-contain shrink-0"
      onLoad={icon.onLoad}
      onError={icon.onError}
    />
  )
}

/** 倒数日：目标日期 + 剩余天数 */
function CountdownBody({
  widget,
  color,
  subColor,
  onDataChange,
}: {
  widget: WidgetState
  color: string
  subColor: string
  onDataChange?: (data: Record<string, unknown>) => void
}) {
  const [title, setTitle] = useState((widget.data?.title as string) ?? '')
  const [date, setDate] = useState((widget.data?.date as string) ?? '')
  const [editing, setEditing] = useState(!widget.data?.date)

  const days = useMemo(() => {
    if (!date) return null
    const target = new Date(date + 'T00:00:00')
    if (Number.isNaN(target.getTime())) return null
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return Math.round((target.getTime() - today.getTime()) / 86400000)
  }, [date])

  const save = () => {
    setEditing(false)
    onDataChange?.({ title, date })
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-1.5">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="比如：项目上线"
          className="widget-field w-full px-1.5 py-1 rounded text-[11px] bg-transparent outline-none"
          style={{ color, border: `1px solid ${subColor}55`, ['--widget-sub' as string]: subColor }}
        />
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="w-full px-1.5 py-1 rounded text-[11px] bg-transparent outline-none"
          style={{ color, border: `1px solid ${subColor}55`, colorScheme: 'dark' }}
        />
        <button
          onClick={save}
          disabled={!date}
          className="py-1 rounded text-[11px] disabled:opacity-40"
          style={{ background: 'rgba(128,128,128,0.2)', color }}
        >
          保存
        </button>
      </div>
    )
  }

  if (days === null) {
    return <Empty text="点这里设置日期" color={subColor} />
  }

  const label =
    days === 0 ? '就是今天' : days > 0 ? `还有 ${days} 天` : `已过 ${-days} 天`

  return (
    <button
      onClick={() => setEditing(true)}
      className="w-full h-full flex flex-col items-center justify-center gap-0.5 text-center"
      title="点击修改"
    >
      <span className="text-[10px] truncate max-w-full" style={{ color: subColor }}>
        {title || '倒数日'}
      </span>
      <span className="text-2xl font-semibold tabular-nums leading-none" style={{ color }}>
        {days === 0 ? '🎉' : Math.abs(days)}
      </span>
      <span className="text-[10px]" style={{ color: subColor }}>
        {label}
      </span>
    </button>
  )
}

/** 番茄钟：25 分钟专注，可暂停重置 */
function PomodoroBody({
  color,
  subColor,
  onWallpaper,
}: {
  color: string
  subColor: string
  onWallpaper: boolean
}) {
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
    <div className="h-full flex flex-col items-center justify-center gap-1.5">
      <span className="text-2xl font-semibold tabular-nums leading-none" style={{ color }}>
        {mm}:{ss}
      </span>
      {/* 进度条比圆圈更省空间，小组件里够用 */}
      <div
        className="w-full h-1 rounded-full overflow-hidden"
        style={{ background: 'var(--widget-fill, var(--muted))' }}
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${pct * 100}%`, background: onWallpaper ? '#fff' : 'var(--primary)' }}
        />
      </div>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setRunning((v) => !v)}
          disabled={left === 0}
          className="p-1 rounded-full transition-opacity hover:opacity-75 disabled:opacity-30"
          style={{ color }}
          title={running ? '暂停' : '开始'}
        >
          {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
        <button
          onClick={() => {
            setRunning(false)
            setLeft(DURATION)
          }}
          className="p-1 rounded-full transition-opacity hover:opacity-75"
          style={{ color: subColor }}
          title="重置"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}
