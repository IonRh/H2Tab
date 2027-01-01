/**
 * 可同步偏好的读写
 *
 * 为什么要按字段拆开
 * ----------------
 * `config.appearance` 在 chrome.storage 里是一个整对象。直接整对象同步的话：
 *   A 设备改主题 → 上传 { theme: 'dark', wallpaperDim: 35, ... }
 *   B 设备改模糊度 → 上传 { theme: 'light', wallpaperDim: 60, ... }
 * 后上传的一方会把对方的主题改动盖回去。用户在 A 上改了主题、
 * 在 B 上改了模糊，两边都以为自己的改了，实际只剩一半。
 *
 * 拆成「一条一项」后各自带 updatedAt，逐条比较，两种改动都能留下。
 *
 * 存哪
 * ----
 * 条目存在 chrome.storage 的 `prefs.v1` 键里，跟 `config.appearance` 并存：
 *   - `config.appearance` 仍然是「本机当前的完整设置」，所有 UI 读它，不用改
 *   - `prefs.v1` 只记录每个字段的 updatedAt，供同步判断谁更新
 * 这样不用改动任何现有读取路径，升级也不会丢用户设置。
 */

/** 偏好项在 chrome.storage 里的键 */
const PREFS_KEY = 'prefs.v1'

/** 一条偏好的本地记录：值和它的修改时间 */
export interface PrefEntry {
  key: string
  value: unknown
  updatedAt: string
}

/** key → 条目 */
export type PrefMap = Record<string, PrefEntry>

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.storage?.local
}

/**
 * 没有 chrome.storage 也没有 localStorage 时的兜底。
 *
 * 单元测试（Node）和极少数受限环境两者都没有。之前直接返回空 Map，
 * 结果是「保存设置成功、同步却推不出去任何偏好」，且完全不报错——
 * 排查起来非常费劲。用内存兜底至少让单次运行内保持一致。
 */
let memoryFallback: PrefMap = {}

async function readRaw(): Promise<PrefMap> {
  try {
    if (hasChromeStorage()) {
      const res = await chrome.storage.local.get(PREFS_KEY)
      const v = res[PREFS_KEY]
      return v && typeof v === 'object' ? (v as PrefMap) : {}
    }
    if (typeof localStorage === 'undefined') return { ...memoryFallback }
    const raw = localStorage.getItem(PREFS_KEY)
    return raw ? (JSON.parse(raw) as PrefMap) : {}
  } catch {
    return { ...memoryFallback }
  }
}

async function writeRaw(map: PrefMap): Promise<void> {
  try {
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [PREFS_KEY]: map })
      return
    }
    if (typeof localStorage === 'undefined') {
      memoryFallback = map
      return
    }
    localStorage.setItem(PREFS_KEY, JSON.stringify(map))
  } catch {
    memoryFallback = map
  }
}

/** 读全部偏好条目 */
export const getPrefs = () => readRaw()

/**
 * 把「本机当前的完整设置」展开成一条一项。
 *
 * 传 `now` 时视为用户刚做的改动，所有条目刷新时间戳；
 * 不传时沿用已有条目的时间（首次升级上来的设置没有历史，给一个纪元时间，
 * 免得它一上来就被远端盖掉）。
 */
export function expandAppearance(
  appearance: Record<string, unknown>,
  existing: PrefMap,
  now?: string
): PrefMap {
  const next: PrefMap = { ...existing }
  for (const [field, value] of Object.entries(appearance)) {
    const key = `appearance.${field}`
    const prev = existing[key]
    // 值没变就保留原时间戳，避免每存一次就把别人更新过的字段顶掉
    const same = prev && JSON.stringify(prev.value) === JSON.stringify(value)
    next[key] = {
      key,
      value,
      updatedAt: same ? prev.updatedAt : now ?? prev?.updatedAt ?? new Date(0).toISOString(),
    }
  }
  return next
}

/** 把偏好条目反向拼回完整设置对象（只取 appearance.* 前缀） */
export function collapseAppearance(prefs: PrefMap): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(prefs)) {
    if (!key.startsWith('appearance.')) continue
    out[key.slice('appearance.'.length)] = entry.value
  }
  return out
}

/**
 * 记录设置变更。
 *
 * 只在用户真的改动字段时调用。传进来的 `patch` 是本次改动的字段，
 * 其余字段沿用旧时间戳。
 */
export async function touchAppearance(patch: Record<string, unknown>): Promise<void> {
  const existing = await readRaw()
  const now = new Date().toISOString()
  const next = expandAppearance(patch, existing, now)
  await writeRaw(next)
}

/** 用合并结果覆盖本地偏好表 */
export async function savePrefs(map: PrefMap): Promise<void> {
  await writeRaw(map)
}
