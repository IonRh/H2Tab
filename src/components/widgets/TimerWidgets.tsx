import { Pause, Play, RotateCcw, Flag } from 'lucide-react'
import { elapsedAt, pomodoroPhase, whole, type WidgetData } from '../../lib/widgets/preferences'
import { useWidgetNow } from './useWidgetNow'

export function durationText(seconds: number, hours = false) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60]
  if (hours || seconds >= 3600) parts.unshift(Math.floor(seconds / 3600))
  return parts.map((part) => String(part).padStart(2, '0')).join(':')
}

export function TimerWidget({ data, onData, color, subColor, pomodoro = false }: {
  data?: WidgetData; onData: (data: WidgetData) => void; color: string; subColor: string; pomodoro?: boolean
}) {
  const run = data?.run && typeof data.run === 'object' ? data.run as WidgetData : undefined
  const elapsed = whole(run?.elapsed, 0, 0, Number.MAX_SAFE_INTEGER)
  const startedAt = whole(run?.startedAt, 0, 0, Number.MAX_SAFE_INTEGER)
  const now = useWidgetNow(startedAt ? 250 : 0)
  const countdown = data?.mode === 'countdown'
  const duration = Math.max(1000, (whole(data?.minutes, 5, 0, 999) * 60 + whole(data?.durationSeconds, 0, 0, 59)) * 1000)
  const spent = elapsedAt(elapsed, startedAt, now.getTime())
  const phase = pomodoroPhase(spent, whole(data?.focus, 25, 1, 240) * 60000, whole(data?.rest, 5, 0, 120) * 60000, whole(data?.rounds, 4, 1, 99))
  const done = pomodoro ? phase.done : countdown && spent >= duration
  const running = startedAt > 0 && !done
  const seconds = done ? 0 : pomodoro || countdown ? Math.ceil((pomodoro ? phase.remaining : Math.max(0, duration - spent)) / 1000) : Math.floor(spent / 1000)
  const laps = Array.isArray(run?.laps) ? run.laps.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0) : []
  const save = (next: WidgetData) => onData({ ...data, run: next })
  const button = 'grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--widget-fill)] disabled:opacity-40'
  return <div className="grid content-start justify-items-center gap-1 py-1" style={{ color }}>
    <span className="text-xs" style={{ color: subColor }} role="status">{done ? '已完成' : pomodoro ? `${phase.resting ? '休息' : '专注'} · 第 ${phase.round} 轮` : countdown ? '倒计时' : '正计时'}</span>
    <span className="text-xl font-semibold tabular-nums" aria-live="off">{durationText(seconds)}</span>
    <div className="flex max-w-full flex-wrap justify-center gap-1">
      <button className={button} aria-label={running ? '暂停' : '开始'} title={running ? '暂停' : '开始'} onClick={() => {
        const stamp = Date.now()
        save({ elapsed: running ? elapsedAt(elapsed, startedAt, stamp) : done ? 0 : elapsed, startedAt: running ? 0 : stamp, laps })
      }}>{running ? <Pause className="size-4" /> : <Play className="size-4" />}</button>
      <button className={button} aria-label="重置" title="重置" onClick={() => save({})}><RotateCcw className="size-4" /></button>
      {!pomodoro && !countdown && <button className={button} disabled={!running} aria-label="计次" title="计次" onClick={() => save({ elapsed, startedAt, laps: [...laps.slice(-19), Math.floor(elapsedAt(elapsed, startedAt, Date.now()) / 1000)] })}><Flag className="size-4" /></button>}
    </div>
    {!pomodoro && !countdown && laps.length > 0 && <ol className="w-full text-center text-xs tabular-nums" style={{ color: subColor }}>{laps.slice().reverse().map((lap, i) => <li key={laps.length - i - 1}>计次 {laps.length - i} · {durationText(lap)}</li>)}</ol>}
  </div>
}
