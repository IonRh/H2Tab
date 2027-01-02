/**
 * 把 dist 打包成带签名的 CRX3，并校验签名、扩展 ID 和包内文件。
 *
 * 用法：node scripts/pack-crx.mjs --key <私钥.pem> --out <输出.crx> [--expect-id <扩展ID>] [dist目录]
 * 浏览器路径可用环境变量 CHROME_PATH 指定。
 */
import { spawnSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const args = process.argv.slice(2)
function option(name) {
  const index = args.indexOf(name)
  if (index < 0) return
  const value = args[index + 1]
  if (value === undefined) throw new Error(`${name} 缺少参数`)
  args.splice(index, 2)
  return value
}

const key = option('--key')
const out = option('--out')
const expectId = option('--expect-id')
const usage =
  '用法: node scripts/pack-crx.mjs --key <私钥.pem> --out <输出.crx> [--expect-id <扩展ID>] [dist目录]'
if (!key || !out) {
  console.error(usage)
  process.exit(1)
}
const dist = resolve(args[0] ?? 'dist')

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  if (process.platform === 'win32') return 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  if (process.platform === 'darwin') {
    return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const found = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' })
    if (found.status === 0) return found.stdout.trim()
  }
  throw new Error('找不到 Chrome，请用环境变量 CHROME_PATH 指定浏览器路径')
}

/** 解析 CRX3 头部的 protobuf 字段：字段号 → 内容 */
function parseFields(bytes) {
  let pos = 0
  function integer() {
    let value = 0
    let shift = 0
    let byte
    do {
      if (pos >= bytes.length || shift > 49) throw new Error('CRX 头部损坏')
      byte = bytes[pos++]
      value += (byte & 127) * 2 ** shift
      shift += 7
    } while (byte & 128)
    return value
  }
  const fields = new Map()
  while (pos < bytes.length) {
    const tag = integer()
    const size = integer()
    if ((tag & 7) !== 2 || pos + size > bytes.length) throw new Error('CRX 头部损坏')
    fields.set(tag >>> 3, bytes.subarray(pos, pos + size))
    pos += size
  }
  return fields
}

/** 校验签名并返回扩展 ID（公钥 SHA-256 的前 16 字节，转成 a–p 字符） */
function readCrx(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'Cr24' || bytes.readUInt32LE(4) !== 3) {
    throw new Error('不是有效的 CRX3 文件')
  }
  const offset = 12 + bytes.readUInt32LE(8)
  const header = parseFields(bytes.subarray(12, offset))
  const data = header.get(10000)
  const proof = parseFields(header.get(2))
  const publicKey = proof.get(1)
  if (!data || !publicKey) throw new Error('CRX 头部缺少签名信息')
  const length = Buffer.alloc(4)
  length.writeUInt32LE(data.length)
  const signed = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00'),
    length,
    data,
    bytes.subarray(offset),
  ])
  const key = createPublicKey({ key: publicKey, type: 'spki', format: 'der' })
  if (!verify('sha256', signed, key, proof.get(2))) throw new Error('CRX 签名校验失败')

  const id = parseFields(data).get(1)
  if (Buffer.compare(id, createHash('sha256').update(publicKey).digest().subarray(0, 16))) {
    throw new Error('CRX 中的扩展 ID 与签名公钥不符')
  }
  return {
    id: id.toString('hex').replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16))),
    offset,
  }
}

/** 读出 CRX 内 zip 的全部文件 */
function readZipEntries(bytes, base) {
  let end = -1
  for (let i = bytes.length - 22; i >= base; i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('CRX 内的 zip 损坏')
  const count = bytes.readUInt16LE(end + 10)
  let pos = base + bytes.readUInt32LE(end + 16)
  const entries = []
  for (let n = 0; n < count; n++) {
    if (bytes.readUInt32LE(pos) !== 0x02014b50) throw new Error('CRX 内的 zip 损坏')
    const method = bytes.readUInt16LE(pos + 10)
    const compressedSize = bytes.readUInt32LE(pos + 20)
    const nameLength = bytes.readUInt16LE(pos + 28)
    const extraLength = bytes.readUInt16LE(pos + 30)
    const commentLength = bytes.readUInt16LE(pos + 32)
    const local = base + bytes.readUInt32LE(pos + 42)
    const name = bytes.toString('utf8', pos + 46, pos + 46 + nameLength)
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28)
    const data = bytes.subarray(start, start + compressedSize)
    entries.push({ name, data: method === 8 ? inflateRawSync(data) : data })
    pos += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function listFiles(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix + entry.name
    return entry.isDirectory() ? listFiles(join(dir, entry.name), `${name}/`) : [name]
  })
}

function pack() {
  if (!existsSync(join(dist, 'manifest.json'))) throw new Error(`${dist} 中没有 manifest.json，请先构建`)
  const chrome = findChrome()
  const work = mkdtempSync(join(tmpdir(), 'h2tab-crx-'))
  try {
    // 在临时副本上打包，私钥和中间文件不会留在 dist 旁边
    const stage = join(work, 'extension')
    cpSync(dist, stage, { recursive: true })
    const run = spawnSync(
      chrome,
      [
        '--headless=new',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        `--user-data-dir=${join(work, 'profile')}`,
        `--pack-extension=${stage}`,
        `--pack-extension-key=${resolve(key)}`,
      ],
      { encoding: 'utf8', timeout: 60_000 }
    )
    const file = `${stage}.crx`
    if (run.error) throw run.error
    if (!existsSync(file)) {
      throw new Error(run.stderr?.trim() || `Chrome 打包失败（退出码 ${run.status}），请检查私钥格式`)
    }
    return readFileSync(file)
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 })
  }
}

try {
  if (!existsSync(key)) throw new Error(`找不到私钥：${key}`)
  const crx = pack()
  const { id, offset } = readCrx(crx)

  // zip 里另有目录项，只比较文件
  const files = readZipEntries(crx, offset).filter((entry) => !entry.name.endsWith('/'))
  const expected = listFiles(dist).sort()
  const names = files.map((entry) => entry.name).sort()
  if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error('CRX 内的文件与 dist 不一致')
  for (const entry of files) {
    if (!Buffer.from(entry.data).equals(readFileSync(join(dist, entry.name)))) {
      throw new Error(`CRX 内的 ${entry.name} 与 dist 不一致`)
    }
  }

  if (expectId && id !== expectId) throw new Error(`扩展 ID 是 ${id}，与预期的 ${expectId} 不一致，请检查签名私钥`)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, crx)
  console.log(`已生成 ${out}（${files.length} 个文件，${crx.length} 字节）`)
  console.log(`扩展 ID：${id}`)
} catch (e) {
  console.error(`打包失败：${e.message}`)
  process.exit(1)
}
