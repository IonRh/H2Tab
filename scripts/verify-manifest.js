/**
 * 构建后校验 manifest.json
 *
 * Chrome 对 manifest 的错误提示往往很含糊（「无法加载清单」），
 * 而且扩展加载失败时不一定给出具体原因。这里把常见坑提前查出来，
 * 构建阶段就报错，而不是等手动加载才发现。
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, dirname } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const manifestPath = resolve(dist, 'manifest.json')

if (!existsSync(manifestPath)) {
  console.error('✗ dist/manifest.json 不存在，构建似乎没有完成')
  process.exit(1)
}

const m = JSON.parse(readFileSync(manifestPath, 'utf8'))
const errors = []
const warnings = []

// ---------------------------------------------------------------- 路径存在性

/** 收集 manifest 里所有指向文件/目录的路径 */
function collectPaths(obj, key = '') {
  const paths = []
  if (typeof obj === 'string') {
    // 只收集看起来像路径的值（有扩展名或以 / 结尾），跳过 URL 和权限名
    if (/\.(html|js|css|png|jpg|svg|json)$/i.test(obj) && !/^https?:/.test(obj)) {
      paths.push(obj)
    }
    return paths
  }
  if (Array.isArray(obj)) {
    // host_permissions / permissions 之类是字符串数组，按 key 判断跳过
    if (['permissions', 'host_permissions', 'optional_permissions'].includes(key)) return []
    for (const item of obj) paths.push(...collectPaths(item, key))
    return paths
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) paths.push(...collectPaths(v, k))
  }
  return paths
}

for (const p of collectPaths(m)) {
  if (!existsSync(resolve(dist, p))) {
    errors.push(`manifest 引用的文件不存在：${p}`)
  }
}

// ---------------------------------------------------------------- 已知坑

// default_locale 必须配套 _locales/<locale>/messages.json，否则 Chrome 直接拒绝加载
if (m.default_locale) {
  const localeDir = resolve(dist, '_locales', m.default_locale)
  const messages = resolve(localeDir, 'messages.json')
  if (!existsSync(localeDir)) {
    errors.push(
      `声明了 default_locale="${m.default_locale}" 但缺少 _locales 目录。` +
        `要么补 _locales/${m.default_locale}/messages.json，要么删掉 default_locale`
    )
  } else if (!existsSync(messages)) {
    errors.push(`_locales/${m.default_locale}/ 下缺少 messages.json`)
  } else {
    // 有 _locales 就要确认 __MSG_xxx__ 占位符都有定义
    const msgs = JSON.parse(readFileSync(messages, 'utf8'))
    const json = JSON.stringify(m)
    for (const [, key] of json.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) {
      if (!msgs[key]) errors.push(`manifest 用了 __MSG_${key}__ 但 messages.json 里没有定义`)
    }
  }
} else {
  // 没声明 locale 却用了 __MSG__ 占位符，Chrome 不会替换，会显示成原始字符串
  if (/__MSG_/.test(JSON.stringify(m))) {
    errors.push('manifest 使用了 __MSG_ 占位符，但没有声明 default_locale')
  }
}

// MV3 的 service worker 必须是 ES module 或普通脚本，且不能被拆分
if (m.background?.service_worker) {
  const swPath = resolve(dist, m.background.service_worker)
  if (existsSync(swPath)) {
    const code = readFileSync(swPath, 'utf8')
    // service worker 里出现顶层 import 说明被拆包了，休眠唤醒时容易加载失败
    if (/^import[ {*]/m.test(code)) {
      warnings.push(
        `${m.background.service_worker} 含有顶层 import，说明被拆成了独立 chunk。` +
          `MV3 的 SW 会被频繁休眠唤醒，建议让它自包含（见 vite.config.ts 的 buildBackground）`
      )
    }
  }
}

// ---------------------------------------------------------------- 权限检查

const HIGH_RISK = ['bookmarks', 'history', 'downloads', 'management', 'proxy', 'debugger']
const declared = m.permissions ?? []
const risky = declared.filter((p) => HIGH_RISK.includes(p))
if (risky.length) {
  warnings.push(
    `声明了高敏感权限：${risky.join(', ')}。` +
      `若代码中未实际使用，商店审核可能被质疑，建议移除`
  )
}

// host_permissions 过宽也会被审核关注
if ((m.host_permissions ?? []).includes('<all_urls>')) {
  warnings.push('host_permissions 包含 <all_urls>，商店审核通常要求说明必要性')
}

// ---------------------------------------------------------------- 文件清单

const totalSize = (dir) => {
  let sum = 0
  for (const f of readdirSync(dir)) {
    const p = resolve(dir, f)
    const s = statSync(p)
    sum += s.isDirectory() ? totalSize(p) : s.size
  }
  return sum
}

// ---------------------------------------------------------------- 输出

console.log('检查 manifest.json')
console.log(`  名称：${m.name}`)
console.log(`  版本：${m.version}`)
console.log(`  产物大小：${(totalSize(dist) / 1024 / 1024).toFixed(2)} MB`)

if (warnings.length) {
  console.log('')
  for (const w of warnings) console.log(`  ⚠ ${w}`)
}

if (errors.length) {
  console.log('')
  for (const e of errors) console.error(`  ✗ ${e}`)
  process.exit(1)
}

console.log('  ✓ 通过')
