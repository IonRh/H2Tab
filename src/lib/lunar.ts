/**
 * 农历日期换算
 *
 * 为什么自己实现而不装库：农历只需要年份数据表 + 位运算，
 * 加上几十行代码就够，比引入一个依赖更可控。
 *
 * 数据来源：1900-2100 年的农历年历压缩表，每年用一个十六进制数表示。
 * 这套编码是业界通用做法，已在多个开源项目（lunar-javascript 等）中验证。
 */

/** 1900-2100 年农历数据。每年 1 个数，编码规则见下方注释 */
const LUNAR_INFO = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5d0, 0x14573, 0x052d0, 0x0a9a8, 0x0e950, 0x06aa0,
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b5a0, 0x195a6,
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x055c0, 0x0ab60, 0x096d5, 0x092e0,
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
  0x0d520,
]

const LUNAR_MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊']
const LUNAR_DAYS = [
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
]
const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']
const ZODIAC = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪']

/** 农历某年的闰月是几月，0 表示无闰月 */
function leapMonth(year: number): number {
  return LUNAR_INFO[year - 1900]! & 0xf
}

/** 农历某年闰月的天数 */
function leapDays(year: number): number {
  if (!leapMonth(year)) return 0
  return LUNAR_INFO[year - 1900]! & 0x10000 ? 30 : 29
}

/** 农历某年某月（非闰月）的天数 */
function monthDays(year: number, month: number): number {
  return LUNAR_INFO[year - 1900]! & (0x10000 >> month) ? 30 : 29
}

/** 农历某年的总天数 */
function yearDays(year: number): number {
  let sum = 348 // 12 个月 × 29 天
  for (let i = 0x8000; i > 0x8; i >>= 1) {
    sum += LUNAR_INFO[year - 1900]! & i ? 1 : 0
  }
  return sum + leapDays(year)
}

/**
 * 公历 → 农历。
 * 基准：1900-01-31 是农历 1900 年正月初一。
 */
export function solarToLunar(date: Date): {
  year: number
  month: number
  day: number
  isLeap: boolean
} {
  let offset =
    Math.floor(
      (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
        Date.UTC(1900, 0, 31)) /
        86400000
    )

  let year = 1900
  let temp = 0

  // 逐年扣减，定位到农历年
  while (year < 2101 && offset > 0) {
    temp = yearDays(year)
    offset -= temp
    year++
  }
  if (offset < 0) {
    offset += temp
    year--
  }

  const leap = leapMonth(year)

  // 按「正常月 1..12，闰月紧跟在同名正常月之后」的顺序逐段扣减。
  // 用显式游标而不是取模技巧，闰月的归属才不会有歧义。
  for (let m = 1; m <= 12; m++) {
    // 正常月
    temp = monthDays(year, m)
    if (offset < temp) {
      return { year, month: m, day: offset + 1, isLeap: false }
    }
    offset -= temp

    // 若今年闰的就是这个月，紧接着扣一次闰月
    if (leap === m) {
      temp = leapDays(year)
      if (offset < temp) {
        return { year, month: m, day: offset + 1, isLeap: true }
      }
      offset -= temp
    }
  }

  // 理论上走不到这里（offset 一定小于全年天数），保底返回腊月末
  return { year, month: 12, day: monthDays(year, 12), isLeap: false }
}

/**
 * 农历日期的中文文本，如「冬月初六」「腊月初一」「闰四月初三」。
 */
export function lunarText(date: Date): string {
  const { month, day, isLeap } = solarToLunar(date)
  const monthName = LUNAR_MONTHS[month - 1] ?? ''
  const dayName = LUNAR_DAYS[day - 1] ?? ''
  const leap = isLeap ? '闰' : ''
  // 初一显示月名更符合习惯（腊月初一 而非 腊月廿三）
  if (day === 1) return `${leap}${monthName}月`
  return `${leap}${monthName}月${dayName}`
}

/** 干支纪年 + 生肖，如「乙巳蛇年」 */
export function ganzhiText(date: Date): string {
  const { year } = solarToLunar(date)
  // 1900 年是庚子年，天干对应索引 6、地支 0
  const stem = STEMS[(year - 4) % 10] ?? ''
  const branch = BRANCHES[(year - 4) % 12] ?? ''
  const zodiac = ZODIAC[(year - 4) % 12] ?? ''
  return `${stem}${branch}${zodiac}年`
}
