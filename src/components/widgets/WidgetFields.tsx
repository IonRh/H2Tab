import type { ReactNode } from 'react'
import type { WidgetType } from '../../lib/types'
import { CITIES, WEEK, WORK_DAYS, text, type WidgetData } from '../../lib/widgets/preferences'

export function WidgetFields({ type, data, onChange }: { type: WidgetType; data: WidgetData; onChange: (key: string, value: unknown) => void }) {
  const field = 'w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground'
  const label = (name: string, input: ReactNode) => <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">{name}{input}</label>
  const input = (name: string, key: string, fallback = '', inputType = 'text') => label(name, <input className={field} type={inputType} value={text(data, key, fallback)} onChange={(e) => onChange(key, e.target.value)} />)
  const area = (name: string, key: string) => label(name, <textarea rows={3} className={field} value={text(data, key)} onChange={(e) => onChange(key, e.target.value)} />)
  const number = (name: string, key: string, fallback: number, max: number, min = 1) => {
    const value = data[key]
    const valid = typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    return label(name, <input className={field} type="number" min={min} max={max} step="1" required value={value === '' ? '' : valid ? value : fallback} onChange={(e) => onChange(key, e.target.value === '' ? '' : e.target.valueAsNumber)} />)
  }
  const select = (name: string, key: string, options: [string, string][]) => label(name, <select className={field} value={text(data, key, options[0]?.[0])} onChange={(e) => onChange(key, e.target.value)}>{options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select>)
  const check = (name: string, key: string, fallback = false) => <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={typeof data[key] === 'boolean' ? Boolean(data[key]) : fallback} onChange={(e) => onChange(key, e.target.checked)} />{name}</label>
  const format = () => select('时间格式', 'format', [['24', '24 小时'], ['12', '12 小时']])
  const choices = <T extends string | number>(title: string, key: string, options: ReadonlyArray<readonly [string, T]>, defaults: readonly T[]) => {
    const active = Array.isArray(data[key]) ? data[key] as T[] : defaults
    return <fieldset className="min-w-0"><legend className="mb-1 text-xs text-muted-foreground">{title}</legend><div className="grid grid-cols-3 gap-1">{options.map(([name, value]) => <label key={value} className="flex min-h-9 items-center gap-1 rounded-lg bg-muted px-2 text-xs"><input type="checkbox" checked={active.includes(value)} onChange={(e) => onChange(key, e.target.checked ? [...active, value] : active.filter((x) => x !== value))} />{name}</label>)}</div></fieldset>
  }
  switch (type) {
    case 'clock': return <>{format()}{check('显示秒数', 'seconds', true)}{check('显示日期', 'showDate', true)}</>
    case 'calendar': return <>{select('每周从哪天开始', 'weekStart', [['monday', '周一'], ['sunday', '周日']])}{check('显示农历', 'lunar')}</>
    case 'countdown': return <>{input('事件名称', 'title')}{input('目标日期', 'date', '', 'date')}{check('每年重复', 'yearly')}</>
    case 'offwork': return <>{input('下班时间', 'endTime', '18:00', 'time')}{choices('工作日', 'workDays', [...WEEK].map((d, i) => [`周${d}`, i] as const), WORK_DAYS)}</>
    case 'pomodoro': return <div className="grid grid-cols-3 gap-2">{number('专注（分）', 'focus', 25, 240)}{number('休息（分）', 'rest', 5, 120, 0)}{number('轮数', 'rounds', 4, 99)}</div>
    case 'timer': return <>{select('模式', 'mode', [['stopwatch', '正计时'], ['countdown', '倒计时']])}{(data.mode ?? 'stopwatch') === 'countdown' && <div className="grid grid-cols-2 gap-2">{number('分钟', 'minutes', 5, 999, 0)}{number('秒钟', 'durationSeconds', 0, 59, 0)}</div>}</>
    case 'worldclock': return <>{format()}{choices('显示城市', 'zones', CITIES, CITIES.slice(0, 3).map((x) => x[1]))}</>
    case 'note': return <>{input('便签名称', 'title')}{area('便签正文', 'text')}</>
    case 'record': return input('记录本名称', 'title')
    case 'todo': return <>{input('清单名称', 'title')}{check('隐藏已完成', 'hideDone')}</>
    case 'habit': return input('习惯名称', 'title')
    case 'text': return <>{area('展示文字', 'text')}{select('对齐方式', 'align', [['center', '居中'], ['left', '靠左'], ['right', '靠右']])}{select('字号', 'size', [['normal', '标准'], ['large', '大字']])}</>
    case 'quote': return <>{area('自定义格言（留空使用内置内容）', 'text')}{input('出处或署名', 'author')}{check('显示农历', 'lunar', true)}</>
    default: return null
  }
}
