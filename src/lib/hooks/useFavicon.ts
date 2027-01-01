import { useEffect, useState } from 'react'
import { faviconUrl } from '../ui'

const TIMEOUT_MS = 1200
const FAILED_TTL_MS = 60_000
const failures = new Map<string, number>()

interface Options {
  stored?: string
  url: string
  size?: number
}

/** 自定义图片优先，其余使用 Chrome 缓存；失败时交给调用方显示占位。 */
export function useFavicon({ stored, url, size = 64 }: Options) {
  const cached = faviconUrl(url, size)
  const custom = stored?.startsWith('data:image/png;base64,') ? stored : undefined
  const [failed, setFailed] = useState<string | null>(null)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const candidate = custom && custom !== failed ? custom : cached
  const knownFailure = candidate && !candidate.startsWith('data:') && (failures.get(candidate) ?? 0) > Date.now()
  const src = candidate && candidate !== failed && !knownFailure ? candidate : null
  const loaded = src !== null && src === loadedSrc

  const onError = () => {
    if (!src) return
    if (!src.startsWith('data:')) {
      if (failures.size >= 512) failures.clear()
      failures.set(src, Date.now() + FAILED_TTL_MS)
    }
    setFailed(src)
  }

  useEffect(() => {
    if (!src || loaded) return
    const timer = window.setTimeout(onError, TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [src, loaded])

  return { src, loaded, settled: loaded || !src, onError, onLoad: () => setLoadedSrc(src) }
}
