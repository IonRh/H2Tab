import { describe, expect, it } from 'vitest'
import { daysUntil, elapsedAt, pomodoroPhase } from './preferences'

describe('小组件日期和计时', () => {
  it('按日历日计数，不受夏令时或月份长度影响', () => {
    expect(daysUntil('2027-03-15', '2027-03-13')).toBe(2)
    expect(daysUntil('2027-01-01', '2027-01-02')).toBe(-1)
    expect(daysUntil('2027-02-29', '2027-01-02')).toBeNull()
    expect(daysUntil('2027-01-01', '2027-01-01')).toBe(0)
  })
  it('周年可跨年，闰日重复时跳过平年', () => {
    expect(daysUntil('2025-01-02', '2027-01-01', true)).toBe(1)
    expect(daysUntil('2025-01-02', '2027-01-02', true)).toBe(0)
    expect(daysUntil('2024-02-29', '2027-02-28', true)).toBe(366)
  })
  it('根据存储的时间戳追上休眠期间的进度，暂停时保持不变', () => {
    expect(elapsedAt(1500, 2000, 86000)).toBe(85500)
    expect(elapsedAt(1500, 0, 100000)).toBe(1500)
    expect(elapsedAt(1500, 9000, 7000)).toBe(1500)
  })
  it('支持跨过多个番茄阶段且尾轮没有休息', () => {
    expect(pomodoroPhase(25, 25, 5, 4)).toEqual({ round: 1, resting: true, remaining: 5, done: false })
    expect(pomodoroPhase(62, 25, 5, 4)).toEqual({ round: 3, resting: false, remaining: 23, done: false })
    expect(pomodoroPhase(115, 25, 5, 4)).toEqual({ round: 4, resting: false, remaining: 0, done: true })
  })
})
