const KEY = 'H2Tab.searchHistory'
const LEGACY_KEY = 'tabmark.searchHistory'
const LIMIT = 10

// 仅保存在新标签页本地，跳转前同步写入，不参与 WebDAV 同步。
export function readSearchHistory(): string[] {
  try {
    const current = localStorage.getItem(KEY)
    const raw = current ?? localStorage.getItem(LEGACY_KEY)
    const saved: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved.filter((q): q is string => typeof q === 'string' && !!q.trim()).slice(0, LIMIT)
  } catch {
    return []
  }
}

export function rememberSearch(value: string) {
  const query = value.trim()
  if (!query) return
  const rest = readSearchHistory().filter((q) => q.toLowerCase() !== query.toLowerCase())
  try {
    localStorage.setItem(KEY, JSON.stringify([query, ...rest].slice(0, LIMIT)))
  } catch {
    // 存储不可用时仍允许正常搜索。
  }
}

export function clearSearchHistory() {
  localStorage.removeItem(LEGACY_KEY)
  localStorage.removeItem(KEY)
}

export function removeSearchHistory(query: string): string[] {
  const remaining = readSearchHistory().filter((item) => item !== query)
  localStorage.setItem(KEY, JSON.stringify(remaining))
  return remaining
}
