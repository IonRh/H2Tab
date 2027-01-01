/**
 * 打包成可上传 Chrome 商店的 zip。
 * 用法：pnpm build && pnpm zip
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')

if (!existsSync(dist)) {
  console.error('找不到 dist 目录，请先执行 pnpm build')
  process.exit(1)
}

const version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version
const outDir = resolve(root, 'release')
mkdirSync(outDir, { recursive: true })

const outFile = resolve(outDir, `tabmark-${version}.zip`)

// Windows 用 PowerShell 压缩，其它平台用 zip 命令
if (process.platform === 'win32') {
  execSync(
    `powershell -NoProfile -Command "Compress-Archive -Path '${dist}\\*' -DestinationPath '${outFile}' -Force"`,
    { stdio: 'inherit' }
  )
} else {
  execSync(`cd "${dist}" && zip -r "${outFile}" .`, { stdio: 'inherit' })
}

console.log(`\n已打包：${outFile}`)
