/**
 * 最小 WebDAV 服务器，只用于本地验证同步流程（不参与打包）。
 *
 * 支持的动词刚好够 tabmark 的同步用：
 *   PROPFIND  查文件是否存在（statFile）
 *   GET       下载
 *   PUT       上传（自动建父目录）
 *   MKCOL     建目录
 *
 * 为什么自己写：验证「设置和布局能不能同步」需要一个真能跑的
 * 远端，装 wsgidav 或 webdav-server 都是几十 MB 的依赖，
 * 而这几十行动词处理就够覆盖同步用到的全部路径。
 *
 * 用法：
 *   node scripts/mock-webdav.mjs [端口] [数据目录]
 */

import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'

const port = Number(process.argv[2] ?? 8532)
const root = process.argv[3] ?? mkdtempSync(join(tmpdir(), 'tabmark-dav-'))

/** Basic Auth 用户名密码，随便定一个用于验证 */
const USER = 'test'
const PASS = 'test'
const EXPECTED = 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64')

mkdirSync(root, { recursive: true })

/** 把 URL 路径映射到本地文件，禁止跳出数据目录 */
function resolvePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0])
  // 防止 ../ 穿越
  const rel = normalize(clean).replace(/^([/\\])+/, '').replace(/^(\.\.[/\\])+/, '')
  return join(root, rel)
}

const server = createServer((req, res) => {
  // 认证
  if (req.headers.authorization !== EXPECTED) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="dav"' })
    res.end()
    return
  }

  const file = resolvePath(req.url)

  if (req.method === 'PROPFIND') {
    if (!existsSync(file)) {
      res.writeHead(404)
      res.end()
      return
    }
    const st = statSync(file)
    res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' })
    res.end(`<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:propstat>
      <d:prop>
        <d:getlastmodified>${st.mtime.toUTCString()}</d:getlastmodified>
        <d:getcontentlength>${st.isFile() ? st.size : 0}</d:getcontentlength>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`)
    return
  }

  if (req.method === 'MKCOL') {
    try {
      mkdirSync(file, { recursive: true })
      res.writeHead(201)
    } catch {
      res.writeHead(405)
    }
    res.end()
    return
  }

  if (req.method === 'GET') {
    if (!existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(readFileSync(file))
    return
  }

  if (req.method === 'PUT') {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      try {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, body)
        res.writeHead(201)
      } catch (e) {
        res.writeHead(500)
        res.end(String(e))
        return
      }
      res.end()
    })
    return
  }

  res.writeHead(405)
  res.end()
})

server.listen(port, () => {
  console.log(`mock WebDAV: http://127.0.0.1:${port}  root=${root}`)
  console.log(`  认证：${USER} / ${PASS}`)
})
