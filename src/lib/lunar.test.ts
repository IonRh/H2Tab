/**
 * 农历换算测试
 *
 * 基准来自权威的春节日期（农历正月初一对应公历日期），
 * 以及闰月这类容易算错的特殊年份。
 */

import { describe, it, expect } from 'vitest'
import { solarToLunar, lunarText, ganzhiText } from './lunar'

/** 用当天中午建日期，避开时区导致的跨日偏移 */
const d = (iso: string) => new Date(`${iso}T12:00:00`)

describe('solarToLunar — 春节锚点', () => {
  // 这些年公历春节当天的农历一定是正月初一
  const springFestivals = [
    ['2020-01-25', 2020],
    ['2021-02-12', 2021],
    ['2022-02-01', 2022],
    ['2023-01-22', 2023],
    ['2024-02-10', 2024],
    ['2025-01-29', 2025],
    ['2026-02-17', 2026],
    ['2027-02-06', 2027],
  ] as const

  for (const [iso, year] of springFestivals) {
    it(`${iso} 是 ${year} 年正月初一`, () => {
      const r = solarToLunar(d(iso))
      expect(r.year).toBe(year)
      expect(r.month).toBe(1)
      expect(r.day).toBe(1)
      expect(r.isLeap).toBe(false)
    })
  }
})

describe('solarToLunar — 闰月', () => {
  it('2020-05-23 是闰四月初一（2020 年闰四月）', () => {
    const r = solarToLunar(d('2020-05-23'))
    expect(r.isLeap).toBe(true)
    expect(r.month).toBe(4)
    expect(r.day).toBe(1)
  })

  it('2023-03-22 是闰二月初一（2023 年闰二月）', () => {
    const r = solarToLunar(d('2023-03-22'))
    expect(r.isLeap).toBe(true)
    expect(r.month).toBe(2)
    expect(r.day).toBe(1)
  })
})

describe('solarToLunar — 月份边界', () => {
  it('2027-01-07 是冬月三十，2027-01-08 是腊月初一', () => {
    const before = solarToLunar(d('2027-01-07'))
    expect(before.month).toBe(11)
    expect(before.day).toBe(30)

    const after = solarToLunar(d('2027-01-08'))
    expect(after.month).toBe(12)
    expect(after.day).toBe(1)
  })

  it('腊月之后跨到正月，年份要正确进位', () => {
    // 2027-02-05 是除夕（腊月廿九），02-06 进入 2027 年正月初一
    const eve = solarToLunar(d('2027-02-05'))
    expect(eve.month).toBe(12)

    const newYear = solarToLunar(d('2027-02-06'))
    expect(newYear.year).toBe(2027)
    expect(newYear.month).toBe(1)
    expect(newYear.day).toBe(1)
  })
})

describe('lunarText', () => {
  it('初一显示月名，不显示日名', () => {
    expect(lunarText(d('2027-02-06'))).toBe('正月')
  })

  it('普通日期显示月名 + 日名', () => {
    expect(lunarText(d('2026-12-25'))).toBe('冬月十七')
  })

  it('闰月带「闰」字前缀', () => {
    expect(lunarText(d('2020-05-23'))).toBe('闰四月')
  })

  it('腊月显示为「腊」而非「十二」', () => {
    const text = lunarText(d('2027-01-08'))
    expect(text).toContain('腊月')
  })
})

describe('ganzhiText', () => {
  it('2024 是甲辰龙年', () => {
    expect(ganzhiText(d('2024-02-10'))).toBe('甲辰龙年')
  })

  it('2025 是乙巳蛇年', () => {
    expect(ganzhiText(d('2025-01-29'))).toBe('乙巳蛇年')
  })

  it('1900 是庚子鼠年', () => {
    expect(ganzhiText(d('1900-01-31'))).toBe('庚子鼠年')
  })
})

describe('跨年份连续性', () => {
  it('连续两天农历日必须相差 1（或在月底归 1）', () => {
    // 扫一大段时间，确保没有跳日或重复
    let prev = solarToLunar(d('2024-01-01'))
    for (let i = 1; i < 800; i++) {
      const cur = solarToLunar(new Date(Date.UTC(2024, 0, 1) + i * 86400000))
      const sequential =
        // 同月递增
        (cur.day === prev.day + 1 && cur.month === prev.month && cur.isLeap === prev.isLeap) ||
        // 进入下一月
        cur.day === 1
      expect(sequential, `第 ${i} 天不连续：${JSON.stringify(prev)} → ${JSON.stringify(cur)}`).toBe(true)
      prev = cur
    }
  })
})
