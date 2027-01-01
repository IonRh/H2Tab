/**
 * 搜索引擎配置
 * 用扩展内打包的 SVG 图标而不是图标字体，避免额外的网络请求（扩展离线也要能用）
 */

import type { BuiltinSearchEngine, CustomSearchEngine, SearchEngine } from './types'

export interface EngineDef {
  id: SearchEngine
  name: string
  /** 搜索 URL 模板，{q} 会被替换成编码后的关键词 */
  urlTemplate: string
  /** 随扩展打包的 SVG 路径 */
  icon?: string
}

export const ENGINES: Record<BuiltinSearchEngine, EngineDef> = {
  bing: {
    id: 'bing',
    name: 'Bing',
    urlTemplate: 'https://www.bing.com/search?q={q}',
    icon: '/search-engines/bing.svg',
  },
  google: {
    id: 'google',
    name: 'Google',
    urlTemplate: 'https://www.google.com/search?q={q}',
    icon: '/search-engines/google.svg',
  },
  baidu: {
    id: 'baidu',
    name: '百度',
    urlTemplate: 'https://www.baidu.com/s?wd={q}',
    icon: '/search-engines/baidu.svg',
  },
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    urlTemplate: 'https://duckduckgo.com/?q={q}',
    icon: '/search-engines/duckduckgo.svg',
  },
}

export const ENGINE_LIST = Object.values(ENGINES)

/** 关键词必须放在路径、查询或片段中，不允许替换协议或主机。 */
export function isSearchTemplate(template: string): boolean {
  try {
    const marker = 'tabmark-query-marker'
    if (!template.includes('{q}') || template.includes(marker)) return false
    const url = new URL(template.replaceAll('{q}', marker))
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password &&
      !url.host.includes(marker) && (url.pathname + url.search + url.hash).includes(marker)
  } catch {
    return false
  }
}

export function searchEngines(custom: CustomSearchEngine[] = []): EngineDef[] {
  return [...ENGINE_LIST, ...custom.filter((e) => isSearchTemplate(e.urlTemplate))]
}

export function getSearchEngine(id: SearchEngine, custom?: CustomSearchEngine[]): EngineDef {
  return searchEngines(custom).find((engine) => engine.id === id) ?? ENGINES.bing
}

/** 拼接搜索 URL。 */
export function buildSearchUrl(engine: SearchEngine, query: string, custom?: CustomSearchEngine[]): string {
  return getSearchEngine(engine, custom).urlTemplate.replaceAll('{q}', encodeURIComponent(query))
}
