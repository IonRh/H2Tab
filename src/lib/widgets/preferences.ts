export type WidgetData = Record<string, unknown>

export function text(data: WidgetData | undefined, key: string, fallback = '') {
  const value = data?.[key]
  return typeof value === 'string' ? value : fallback
}

export function whole(value: unknown, fallback: number, min = 1, max = 999) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback
}

export const WORK_DAYS = [1, 2, 3, 4, 5]
export const WEEK = '日一二三四五六'
export const CITIES = [
  ['北京', 'Asia/Shanghai'], ['纽约', 'America/New_York'], ['伦敦', 'Europe/London'],
  ['东京', 'Asia/Tokyo'], ['新加坡', 'Asia/Singapore'], ['巴黎', 'Europe/Paris'],
  ['迪拜', 'Asia/Dubai'], ['悉尼', 'Australia/Sydney'], ['洛杉矶', 'America/Los_Angeles'],
] as const

export function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function daysUntil(date: string, today: string, yearly = false) {
  const parse = (key: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return NaN
    const stamp = Date.parse(`${key}T00:00:00Z`)
    return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === key ? stamp : NaN
  }
  const target = parse(date)
  const start = parse(today)
  if (!Number.isFinite(target) || !Number.isFinite(start)) return null
  if (!yearly || target >= start) return Math.trunc((target - start) / 86400000)
  // 闰日只在有 2 月 29 日的年份重复。
  for (let y = Number(today.slice(0, 4)); y <= 9999; y++) {
    const next = parse(`${String(y).padStart(4, '0')}${date.slice(4)}`)
    if (next >= start) return Math.trunc((next - start) / 86400000)
  }
  return null
}

export function elapsedAt(elapsed: number, startedAt: number, now: number) {
  return elapsed + (startedAt > 0 ? Math.max(0, now - startedAt) : 0)
}

export function pomodoroPhase(elapsed: number, focus: number, rest: number, rounds: number) {
  const cycle = focus + rest
  const total = cycle * rounds - rest
  if (elapsed >= total) return { round: rounds, resting: false, remaining: 0, done: true }
  const offset = elapsed % cycle
  return { round: Math.floor(elapsed / cycle) + 1, resting: offset >= focus, remaining: (offset < focus ? focus : cycle) - offset, done: false }
}
