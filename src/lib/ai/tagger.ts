/**
 * AI 自动打标签
 *
 * 走 OpenAI 兼容协议（/chat/completions），
 * 因此 DeepSeek、智谱、OpenAI、硅基流动、本地 Ollama 都能直接用。
 * 请求从 service worker 发出，绕开 CORS。
 */

import type { AIConfig } from '../types'

export interface TagSuggestion {
  tags: string[]
  description?: string
}

const SYSTEM_PROMPT = `你是一个书签分类助手。用户会给你网页的标题、URL 和正文摘要，你要给出精准的分类标签。

规则：
- 标签要简洁，一般 2-4 个汉字，也可以用常见英文技术名词（如 React、Docker）
- 优先复用用户已有的标签
- 不要输出过于宽泛的标签（如「网站」「其他」「工具」）
- 只输出 JSON，不要任何解释文字`

/** 从模型输出里提取 JSON，容忍 ```json 包裹和前后废话 */
function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const candidate = fenced?.[1] ?? text
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型未返回 JSON')
  }
  return JSON.parse(candidate.slice(start, end + 1))
}

export interface PageContext {
  url: string
  title: string
  /** 页面正文前若干字，可选 */
  excerpt?: string
  /** 用户已有标签，用于提示模型复用 */
  existingTags?: string[]
}

/**
 * 请求模型生成标签。
 * 出错时抛出带中文说明的 Error，由调用方决定是否降级到规则打标签。
 */
export async function suggestTags(
  cfg: AIConfig,
  page: PageContext
): Promise<TagSuggestion> {
  if (!cfg.apiKey) throw new Error('未配置 AI API Key')
  if (!cfg.baseUrl) throw new Error('未配置 AI 接口地址')

  const existing = page.existingTags?.slice(0, 60).join('、') ?? '（无）'

  const userPrompt = [
    `标题：${page.title}`,
    `URL：${page.url}`,
    page.excerpt ? `正文摘要：${page.excerpt.slice(0, 800)}` : '',
    `已有标签：${existing}`,
    '',
    `请给出 ${cfg.minTags}-${cfg.maxTags} 个标签，并按此 JSON 格式输出：`,
    `{"tags": ["标签1", "标签2"], "description": "一句话描述（20字内）"}`,
  ]
    .filter(Boolean)
    .join('\n')

  const endpoint = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)

  let res: Response
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.2,
        max_tokens: 300,
      }),
      signal: controller.signal,
    })
  } catch (e) {
    clearTimeout(timer)
    if ((e as Error).name === 'AbortError') {
      throw new Error('AI 请求超时（30 秒），请检查接口地址或网络')
    }
    throw new Error('AI 请求失败：无法连接到接口，请检查地址和网络')
  }
  clearTimeout(timer)

  if (res.status === 401) throw new Error('AI 认证失败：API Key 无效或已过期')
  if (res.status === 429) throw new Error('AI 请求频率超限，请稍后再试')
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`AI 接口返回 ${res.status}：${body.slice(0, 200)}`)
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('AI 返回内容为空')

  let parsed: unknown
  try {
    parsed = extractJson(content)
  } catch {
    throw new Error('AI 返回格式无法解析，请换一个模型试试')
  }

  const obj = parsed as { tags?: unknown; description?: unknown }
  const tags = Array.isArray(obj.tags)
    ? obj.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : []

  if (tags.length === 0) throw new Error('AI 未给出有效标签')

  return {
    tags: tags.slice(0, cfg.maxTags).map((t) => t.trim()),
    description: typeof obj.description === 'string' ? obj.description.trim() : undefined,
  }
}

/**
 * 规则打标签：AI 不可用时的降级方案。
 * 用域名 + URL 路径 + 标题切词，够用且零成本。
 */
export function ruleBasedTags(page: PageContext): string[] {
  const tags = new Set<string>()

  // 域名主干：github.com → GitHub
  try {
    const host = new URL(page.url).hostname.replace(/^www\./, '')
    const main = host.split('.').slice(0, -1).join('.') || host
    if (main && main.length <= 20) {
      tags.add(main.charAt(0).toUpperCase() + main.slice(1))
    }
  } catch {
    // URL 非法，跳过
  }

  // 标题按常见分隔符切词，取有意义的片段
  const segments = page.title
    .split(/[-|—–·_/|]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 12)

  for (const seg of segments) {
    if (tags.size >= 4) break
    // 过滤纯符号和无意义词
    if (/^[\d\s.\-_]+$/.test(seg)) continue
    tags.add(seg)
  }

  return [...tags].slice(0, 4)
}
