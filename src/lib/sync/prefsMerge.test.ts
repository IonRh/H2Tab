/**
 * 偏好与布局合并测试
 *
 * 这两块的合并规则和实体合并不一样，容易在改动时被顺手「统一」掉，
 * 所以单独把行为钉死。
 */

import { describe, it, expect } from 'vitest'
import { mergePrefs, mergeLayout, prefsToRemote } from './prefsMerge'
import type { PrefMap } from './prefs'
import type { SyncPref } from '../types'

const T = (iso: string) => iso

function localPref(key: string, value: unknown, iso: string): [string, PrefMap[string]] {
  return [key, { key, value, updatedAt: T(iso) }]
}

function remotePref(key: string, value: unknown, iso: string): SyncPref {
  return { key, value, updatedAt: T(iso) }
}

describe('mergePrefs — 按字段合并', () => {
  it('两台设备改不同字段，两边改动都保留', () => {
    // A 设备把主题改成深色，B 设备把模糊度改成 40
    const local: PrefMap = Object.fromEntries([
      localPref('appearance.theme', 'dark', '2027-01-02T00:00:00.000Z'),
      localPref('appearance.widgetBlur', 28, '2027-01-01T00:00:00.000Z'),
    ])
    const remote = [
      remotePref('appearance.theme', 'light', '2027-01-01T00:00:00.000Z'),
      remotePref('appearance.widgetBlur', 40, '2027-01-02T00:00:00.000Z'),
    ]

    const r = mergePrefs(local, remote)

    expect(r.merged['appearance.theme']?.value).toBe('dark')
    expect(r.merged['appearance.widgetBlur']?.value).toBe(40)
    // 主题是本地赢，模糊是远端赢
    expect(r.changedLocally['appearance.widgetBlur']).toBe(40)
    expect(r.changedLocally['appearance.theme']).toBeUndefined()
    expect(r.toPush.map((p) => p.key)).toContain('appearance.theme')
  })

  it('整对象同步会丢的那一半，这里能留下', () => {
    /*
      回归用例：如果将来有人把偏好改回「一个 appearance 大对象」，
      这个断言会失败——A 改主题、B 改模糊，后者会连主题一起盖掉。
    */
    const local: PrefMap = Object.fromEntries([
      localPref('appearance.theme', 'dark', '2027-01-02T00:00:00.000Z'),
    ])
    const remote = [
      remotePref('appearance.wallpaperDim', 60, '2027-01-02T00:00:00.000Z'),
    ]

    const r = mergePrefs(local, remote)

    expect(r.merged).toHaveProperty('appearance.theme')
    expect(r.merged).toHaveProperty('appearance.wallpaperDim')
    expect(r.merged['appearance.theme']?.value).toBe('dark')
    expect(r.merged['appearance.wallpaperDim']?.value).toBe(60)
    expect(r.dirty).toBe(true)
  })

  it('只有远端有的字段被采纳', () => {
    const r = mergePrefs({}, [remotePref('appearance.clockFormat', '12h', '2027-01-01T00:00:00.000Z')])
    expect(r.merged['appearance.clockFormat']?.value).toBe('12h')
    expect(r.pulledCount).toBe(1)
    expect(r.dirty).toBe(true)
  })

  it('时间相同视为同一版本，不算冲突', () => {
    const iso = '2027-01-01T00:00:00.000Z'
    const local: PrefMap = Object.fromEntries([localPref('appearance.theme', 'dark', iso)])
    const r = mergePrefs(local, [remotePref('appearance.theme', 'light', iso)])

    // 时间一样就不动，保留本机值
    expect(r.merged['appearance.theme']?.value).toBe('dark')
    expect(r.toPush).toHaveLength(0)
    expect(r.dirty).toBe(false)
  })

  it('字符串时间比较跨年也正确', () => {
    // 用字符串比较时间戳是这套逻辑的前提，跨年份/月份不能出错
    const local: PrefMap = Object.fromEntries([
      localPref('appearance.theme', 'dark', '2027-12-31T23:59:59.999Z'),
    ])
    const r = mergePrefs(local, [remotePref('appearance.theme', 'light', '2028-01-01T00:00:00.000Z')])
    expect(r.merged['appearance.theme']?.value).toBe('light')
  })
})

describe('mergeLayout — 只补不覆盖', () => {
  it('本机已有的顺序不被远端覆盖', () => {
    const local = {
      'bm:a': { w: 1, h: 1, order: 1 },
      'bm:b': { w: 1, h: 1, order: 2 },
    }
    const remote = {
      // 另一台把 a 排到了第 5 位，还换了尺寸
      'bm:a': { w: 2, h: 2, order: 5 },
      'bm:c': { w: 1, h: 1, order: 3 },
    }

    const r = mergeLayout(local, remote)

    // 本机的 a 保持原样
    expect(r.merged['bm:a']).toEqual({ w: 1, h: 1, order: 1 })
    // 本机没有的 c 补进来
    expect(r.merged['bm:c']).toEqual({ w: 1, h: 1, order: 3 })
    expect(r.pulledCount).toBe(1)
  })

  it('远端没有布局时原样返回', () => {
    const local = { 'bm:a': { w: 1, h: 1, order: 1 } }
    const r = mergeLayout(local, undefined)
    expect(r.merged).toEqual(local)
    expect(r.pulledCount).toBe(0)
  })

  it('忽略远端布局里的脏数据', () => {
    const r = mergeLayout({}, { 'bm:x': null as never, 'bm:y': { w: 1, h: 1, order: 1 } })
    expect(r.merged['bm:x']).toBeUndefined()
    expect(r.merged['bm:y']).toBeDefined()
  })
})

describe('prefsToRemote — 序列化', () => {
  it('转成数组形式并丢掉空项', () => {
    const map: PrefMap = {
      'appearance.theme': { key: 'appearance.theme', value: 'dark', updatedAt: T('2027-01-01T00:00:00.000Z') },
    }
    const out = prefsToRemote(map)
    expect(out).toHaveLength(1)
    expect(out[0]).toEqual({
      key: 'appearance.theme',
      value: 'dark',
      updatedAt: '2027-01-01T00:00:00.000Z',
    })
  })
})
