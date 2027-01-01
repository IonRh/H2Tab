/**
 * 浏览器原生书签（Chrome 书签栏那一套）的读写。
 *
 * 和 H2Tab 自己的库是两回事：
 *   - H2Tab 的书签在 IndexedDB 里，走 WebDAV 同步
 *   - 这里读的是 `chrome.bookmarks`，也就是浏览器自己的书签管理器
 *
 * 之所以要读它：用户在很多场景下会先用浏览器自带的 Ctrl+D 存书签，
 * 然后希望在新标签页里看到、并挑几个放进网格。没有这个入口，
 * 那些人就得重新在新标签页里手打一遍网址。
 *
 * 只在扩展环境里可用——vite dev 直接开页面时 `chrome.bookmarks` 不存在，
 * 所有函数都返回空数组而不是抛错，让 UI 能正常降级。
 */

/** 一条浏览器书签（只保留列表和添加需要的字段） */
export interface BrowserBookmark {
  id: string
  title: string
  url: string
  parentId: string
  /** 创建时间，毫秒时间戳 */
  dateAdded: number
  /** 所在文件夹的名字，给列表分组显示用 */
  folder: string
}

/** 书签树里的一个文件夹节点 */
export interface BookmarkFolder {
  id: string
  title: string
  parentId?: string
  /** 文件夹内的书签总数（包含所有子文件夹） */
  count: number
  /** 子文件夹 */
  children: BookmarkFolder[]
}

interface ChromeBookmarkNode {
  id: string
  title: string
  url?: string
  parentId?: string
  dateAdded?: number
  children?: ChromeBookmarkNode[]
}

/** 一个文件夹 + 它直接包含的书签 */
export interface FolderContents {
  folder: BookmarkFolder
  /** 直接子书签，按添加时间倒序 */
  bookmarks: BrowserBookmark[]
}

/** 有扩展环境且拿到了 bookmarks 权限才为 true */
export function hasBookmarkApi(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.bookmarks?.getTree
}

async function readTree(): Promise<ChromeBookmarkNode[]> {
  if (!hasBookmarkApi()) return []
  try {
    return (await chrome.bookmarks.getTree()) as ChromeBookmarkNode[]
  } catch {
    // 权限被用户拒绝时会抛，当作没有书签处理
    return []
  }
}

function toFolder(node: ChromeBookmarkNode): BookmarkFolder {
  const children: BookmarkFolder[] = []
  let count = 0
  for (const child of node.children ?? []) {
    if (child.url) {
      count++
    } else {
      const folder = toFolder(child)
      children.push(folder)
      count += folder.count
    }
  }
  return { id: node.id, title: node.title || '书签', parentId: node.parentId, count, children }
}

/**
 * 把浏览器书签整理成一棵文件夹树。
 *
 * Chrome 的根有两个特殊节点（书签栏、其他书签），它们本身是容器不是用户建的文件夹。
 * 这里保留它们的名字当一级，因为用户在原生管理器里就是用这两个名字找东西的——
 * 把两者扁平合并会让「书签栏」和「其他书签」混在一起，很别扭。
 */
export async function listFolders(): Promise<BookmarkFolder[]> {
  const tree = await readTree()

  // 根节点（id: '0'）没有标题，直接展开它的子节点
  const roots = tree.flatMap((r) => r.children ?? [])
  return roots.filter((node) => !node.url).map(toFolder)
}

/** 展平整棵树，只留带 URL 的叶子 */
export async function listBrowserBookmarks(): Promise<BrowserBookmark[]> {
  const tree = await readTree()
  const out: BrowserBookmark[] = []

  const walk = (node: ChromeBookmarkNode, folder: string) => {
    // 根节点没有标题，用它的子文件夹名当层级
    const name = node.url ? folder : node.title || folder
    if (node.url) {
      out.push({
        id: node.id,
        title: node.title || node.url,
        url: node.url,
        parentId: node.parentId ?? '',
        dateAdded: node.dateAdded ?? 0,
        folder: folder || '未分类',
      })
    }
    for (const child of node.children ?? []) walk(child, name)
  }

  for (const root of tree) walk(root, '')

  // 新的在前——用户找「刚加的书签」是主要诉求
  return out.sort((a, b) => b.dateAdded - a.dateAdded)
}

/**
 * 取某个文件夹的直接内容。
 *
 * 「最近添加」不是真文件夹，是个虚拟视图——传 `RECENT_ID` 时返回全库按时间倒序的前 N 条。
 * 用户在管理器里最常做的事就是「刚存的那个在哪」，值得给个固定入口。
 */
export const RECENT_ID = '__recent__'

export async function readFolder(folderId: string, limit = 50): Promise<FolderContents> {
  if (folderId === RECENT_ID) {
    const all = await listBrowserBookmarks()
    const bookmarks = all.filter((b) => isWebUrl(b.url)).slice(0, limit)
    return {
      folder: { id: RECENT_ID, title: '最近添加', count: bookmarks.length, children: [] },
      bookmarks,
    }
  }

  const tree = await readTree()
  let hit: ChromeBookmarkNode | null = null
  const find = (node: ChromeBookmarkNode) => {
    if (hit) return
    if (node.id === folderId) {
      hit = node
      return
    }
    for (const c of node.children ?? []) find(c)
  }
  for (const r of tree) find(r)

  const node = hit as ChromeBookmarkNode | null
  if (!node) {
    return { folder: { id: folderId, title: '文件夹', count: 0, children: [] }, bookmarks: [] }
  }

  const bookmarks = (node.children ?? [])
    .filter((c) => c.url)
    .map((c) => ({
      id: c.id,
      title: c.title || c.url!,
      url: c.url!,
      parentId: c.parentId ?? '',
      dateAdded: c.dateAdded ?? 0,
      folder: node.title || '',
    }))
    .sort((a, b) => b.dateAdded - a.dateAdded)

  return {
    folder: toFolder(node),
    bookmarks,
  }
}

/**
 * 找出 H2Tab 库里还没有的浏览器书签。
 *
 * 按 URL 比对而不是按 id：两边的 id 体系完全无关，
 * 而 URL 是用户眼里的「同一个书签」。只比 origin+pathname，
 * 忽略 utm 之类的查询串差异，避免同一页重复显示两条。
 */
export function findNewBookmarks(
  browserMarks: BrowserBookmark[],
  knownUrls: string[]
): BrowserBookmark[] {
  const known = new Set(knownUrls.map(normalizeUrl))
  const seen = new Set<string>()
  const out: BrowserBookmark[] = []

  for (const b of browserMarks) {
    const key = normalizeUrl(b.url)
    if (known.has(key) || seen.has(key)) continue
    // chrome:// 和扩展页存不进 H2Tab，也打不开
    if (!isWebUrl(b.url)) continue
    seen.add(key)
    out.push(b)
  }
  return out
}

/** 能不能在普通标签页里打开 / 收进 H2Tab */
export function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

/** 去掉查询串和末尾斜杠，只留 origin + pathname */
function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw)
    return `${u.origin}${u.pathname}`.replace(/\/$/, '')
  } catch {
    return raw
  }
}
