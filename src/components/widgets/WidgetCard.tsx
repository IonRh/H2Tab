import {
  Clock,
  TrendingUp,
  BarChart3,
  RefreshCw,
  CalendarDays,
  Timer,
  Calendar,
  Briefcase,
  StickyNote,
  ListTodo,
  Flame,
  Globe,
  Quote,
  BookOpen,
  Type,
  TriangleAlert,
  BookmarkPlus,
} from 'lucide-react'
import type { WidgetState, WidgetType, Bookmark } from '../../lib/types'
import { useWidgetData } from '../../lib/widgets/useWidgetData'
import { useFavicon } from '../../lib/hooks/useFavicon'
import * as Local from './localWidgets'
import { TimerWidget } from './TimerWidgets'
import { RecordWidget } from './RecordWidget'
import { text } from '../../lib/widgets/preferences'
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
  /**
   * 不渲染卡片内的标题栏，内容直接铺满。
   *
   * 给 1×1 这类矮卡片用：72px 高扣掉 34px 标题栏只剩 38px，
   * 倒数日的天数、计时器的按钮都会挤出去。名称本来就由卡片下方那行承载，
   * 标题栏在这类尺寸下只是重复。
   */
  compact?: boolean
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
  record: '记录',
  text: '文字',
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
  record: BookOpen,
  text: Type,
}

/** 各类型对应的图标 */
export const WIDGET_TITLES = TITLES
export const WIDGET_ICONS = ICONS

/**
 * 用户给组件起过名字就用它，否则显示类型名。
 *
 * 为什么不只改卡片内的标题栏：磁贴名称在卡片下面，是唯一「任何尺寸都看得见」
 * 的一行字。倒数日缩到 1×1 时，卡片里只剩天数，事件名必须靠这行承载，
 * 否则得先把卡片拖成 2×2 才认得出是哪个日子。
 */
export function widgetTitle(widget: WidgetState): string {
  return (
    text(widget.data, 'title').trim() ||
    WIDGET_TITLES[widget.type] ||
    '小组件'
  )
}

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
  compact,
  onCollapse,
}: Props & { onCollapse?: () => void }) {
  const Icon = ICONS[widget.type]
  const title = widgetTitle(widget)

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

  if (compact) {
    return (
      <div className="h-full flex flex-col overflow-hidden px-2 py-1" style={palette}>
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
    )
  }

  if (widget.type === 'sync' || widget.type === 'stats') {
    return (
      <div className="h-full overflow-auto" style={palette}>
        <WidgetBody
          widget={widget}
          bookmarks={bookmarks}
          onOpen={onOpen}
          onWallpaper={onWallpaper}
          colors={colors}
          onSync={onSync}
          syncing={syncing}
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
        <div className="stats-card-wrap min-h-full">
          <dl
            className="stats-card grid h-full grid-cols-2 content-center gap-x-2 gap-y-0.5 px-2 py-1"
            aria-label="书签概览"
          >
            <Stat label="书签" value={s.total} color={textColor} sub={subColor} />
            <Stat label="标签" value={s.tags} color={textColor} sub={subColor} />
            <Stat label="本周新增" value={s.addedThisWeek} color={textColor} sub={subColor} />
            <Stat label="未分类" value={s.untagged} color={textColor} sub={subColor} />
          </dl>
        </div>
      )
    }

    case 'sync': {
      const s = data.sync
      if (!s.enabled) {
        return (
          <div className="flex min-h-full items-center px-2 py-1 text-xs" style={{ color: subColor }}>
            同步未启用
          </div>
        )
      }
      // 状态一律带文字，不靠颜色单独传达：红绿在小卡片上分不清
      const state =
        s.status === 'error'
          ? { text: '失败', color: '#f87171', icon: true }
          : s.status === 'ok'
            ? { text: '正常', color: '#4ade80', icon: false }
            : { text: '未同步', color: subColor, icon: false }
      const lastTitle = s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString('zh-CN') : '还没有同步过'
      return (
        <div className="sync-card-wrap min-h-full">
        <div className="sync-card flex h-full flex-col justify-center gap-1 px-2 py-1">
          <dl className="grid min-w-0 gap-y-0.5 text-[11px]" aria-label="同步状态">
            <div className="sync-row flex min-w-0 items-baseline justify-between gap-2">
              <dt className="shrink-0" style={{ color: subColor }}>
                上次同步
              </dt>
              <dd className="truncate tabular-nums" style={{ color: textColor }} title={lastTitle}>
                {s.lastSyncText || '从未'}
              </dd>
            </div>
            <div className="sync-row flex min-w-0 items-baseline justify-between gap-2">
              <dt className="shrink-0" style={{ color: subColor }}>
                状态
              </dt>
              <dd
                className="flex min-w-0 items-center gap-1 truncate"
                style={{ color: state.color }}
                title={s.error || state.text}
              >
                {state.icon && <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />}
                <span className="truncate">{syncing ? '同步中…' : state.text}</span>
              </dd>
            </div>
          </dl>
          {onSync && (
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              aria-busy={syncing}
              className="sync-action mt-0.5 flex shrink-0 items-center justify-center gap-1 py-1 rounded text-[11px] transition-opacity hover:opacity-80 disabled:opacity-50"
              style={{
                background: 'var(--widget-fill, var(--secondary))',
                color: textColor,
              }}
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? 'motion-safe:animate-spin' : ''}`} />
              {syncing ? '同步中…' : '立即同步'}
            </button>
          )}
        </div>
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

    default: {
      const style = { color: textColor, subColor, onWallpaper, data: widget.data }
      const onData = (next: Record<string, unknown>) => onDataChange?.(next)
      switch (widget.type) {
        case 'clock': return <Local.ClockWidget {...style} />
        case 'calendar': return <Local.CalendarWidget {...style} />
        case 'countdown': return <Local.CountdownWidget {...style} />
        case 'offwork': return <Local.OffWorkWidget {...style} />
        case 'pomodoro': return <TimerWidget {...style} onData={onData} pomodoro />
        case 'timer': return <TimerWidget {...style} onData={onData} />
        case 'worldclock': return <Local.WorldClockWidget {...style} />
        case 'quote': return <Local.QuoteWidget {...style} />
        case 'text': return <Local.TextWidget {...style} />
        case 'note': return <Local.NoteWidget {...style} onData={onData} />
        case 'record': return <RecordWidget {...style} onData={onData} />
        case 'todo': return <Local.TodoWidget {...style} onData={onData} />
        case 'habit': return <Local.HabitWidget {...style} onData={onData} />
        default: return null
      }
    }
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
  return <div className="flex min-w-0 items-baseline justify-between gap-1">
    <dt className="truncate text-[10px]" style={{ color: sub }} title={label}>{label}</dt>
    <dd className="truncate text-xs font-semibold tabular-nums" style={{ color }} title={String(value)}>{value}</dd>
  </div>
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
