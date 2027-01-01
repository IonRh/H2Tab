import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSearchHistory, readSearchHistory, rememberSearch } from './searchHistory'

describe('历史搜索', () => {
  beforeEach(() => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('忽略空输入，重复关键词移至最前', () => {
    for (const q of ['API', '百度', ' api ', '  ']) rememberSearch(q)
    expect(readSearchHistory()).toEqual(['api', '百度'])
  })

  it('只保留最近十条，清空不影响其他设置', () => {
    localStorage.setItem('theme', 'dark')
    for (let i = 0; i < 12; i++) rememberSearch(String(i))
    expect(readSearchHistory()).toEqual(['11', '10', '9', '8', '7', '6', '5', '4', '3', '2'])
    clearSearchHistory()
    expect(readSearchHistory()).toEqual([])
    expect(localStorage.getItem('theme')).toBe('dark')
  })

  it('禁用存储时不阻断搜索', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error() }, setItem() { throw new Error() } })
    expect(readSearchHistory()).toEqual([])
    expect(() => rememberSearch('搜索')).not.toThrow()
  })
})
