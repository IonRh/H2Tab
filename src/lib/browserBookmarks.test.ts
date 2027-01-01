import { afterEach, describe, it, expect, vi } from 'vitest'
import { findNewBookmarks, listFolders, readFolder, type BrowserBookmark } from './browserBookmarks'

const bm = (id: string, url: string, title = id, dateAdded = 0, folder = ''): BrowserBookmark => ({
  id,
  title,
  url,
  parentId: 'p',
  dateAdded,
  folder,
})

describe('findNewBookmarks', () => {
  it('滤掉 TabMark 里已有的 URL', () => {
    const out = findNewBookmarks(
      [bm('1', 'https://a.com'), bm('2', 'https://b.com')],
      ['https://a.com']
    )
    expect(out.map((x) => x.url)).toEqual(['https://b.com'])
  })

  it('忽略查询串和末尾斜杠的差异', () => {
    // 同一个页面带 utm 参数不该被当成两个不同书签
    const out = findNewBookmarks(
      [bm('1', 'https://a.com/page?utm_source=x'), bm('2', 'https://a.com/page/')],
      ['https://a.com/page']
    )
    expect(out).toEqual([])
  })

  it('浏览器书签之间重复的 URL 只留一个', () => {
    const out = findNewBookmarks([bm('1', 'https://a.com'), bm('2', 'https://a.com')], [])
    expect(out).toHaveLength(1)
  })

  it('丢掉非 http 协议（chrome://、file:// 之类存不进也打不开）', () => {
    const out = findNewBookmarks(
      [bm('1', 'chrome://settings'), bm('2', 'file:///C:/x'), bm('3', 'https://ok.com')],
      []
    )
    expect(out.map((x) => x.url)).toEqual(['https://ok.com'])
  })

  it('保留查询串本身有语义的 URL 差异', () => {
    // pathname 相同但查询串不同，在 origin+pathname 口径下算同一个——
    // 这是刻意的取舍：宁可少显示一条，也不要同一页在列表里出现两次
    const out = findNewBookmarks([bm('1', 'https://a.com/s?q=1')], ['https://a.com/s?q=2'])
    expect(out).toEqual([])
  })

  it('空输入返回空数组', () => {
    expect(findNewBookmarks([], [])).toEqual([])
  })

  it('URL 解析失败时按原样比对，不抛错', () => {
    const out = findNewBookmarks([bm('1', 'not a url')], [])
    expect(out).toHaveLength(0)
  })
})


describe('浏览器书签目录统计', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('每级目录统计所有后代书签，不把文件夹本身算作书签', async () => {
    const tree = [{ id: '0', children: [
      { id: '1', title: '书签栏', children: [
        { id: 'direct', url: 'https://a.example' },
        { id: '2', title: '子文件夹', children: [
          { id: '3', title: '孙文件夹', children: [
            { id: 'nested', url: 'https://b.example' },
            { id: 'nested-duplicate', url: 'https://b.example' },
          ] },
          { id: '4', title: '空目录', children: [] },
        ] },
      ] },
      { id: '5', title: '其他书签', children: [{ id: 'other', url: 'https://c.example' }] },
    ] }]
    vi.stubGlobal('chrome', { bookmarks: { getTree: vi.fn().mockResolvedValue(tree) } })

    const [bar, other] = await listFolders()
    expect(bar?.count).toBe(3)
    expect(other?.count).toBe(1)
    expect(bar?.children[0]?.count).toBe(2)
    expect(bar?.children[0]?.children.map((folder) => folder.count)).toEqual([2, 0])

    const contents = await readFolder('1')
    expect(contents.folder).toEqual(bar)
    expect(contents.bookmarks.map((bookmark) => bookmark.id)).toEqual(['direct'])
  })
})
