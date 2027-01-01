/**
 * 弹层/卡片 backdrop-filter 是否真的生效的像素级验证。
 *
 * 背景是高频黑白棋盘格：模糊生效 → 卡片内像素趋于均匀，标准差接近 0；
 * 模糊失效（成为 backdrop root 采不到壁纸）→ 条纹原样透出，标准差很高。
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

// 通过环境变量覆盖，不同系统和安装方式下 Chrome 的路径不一样
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const [, , url, selector, waitArg, scriptPath, seedPath] = process.argv
const waitMs = Number(waitArg ?? 1500)
const profile = mkdtempSync(join(tmpdir(), 'tabmark-measure-'))
const port = 9600 + Math.floor(Math.random() * 200)

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--hide-scrollbars', '--window-size=1440,1000',
], { stdio: 'ignore' })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const p = list.find((t) => t.type === 'page')
      if (p) return p
    } catch { /* 还没起来 */ }
    await sleep(250)
  }
  throw new Error('CDP 端口没起来')
}

const page = await target()
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false })
let id = 0
const pending = new Map()
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString())
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id)
    pending.delete(m.id)
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)
  }
})
await new Promise((r) => ws.once('open', r))
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const mid = ++id
    pending.set(mid, { resolve, reject })
    ws.send(JSON.stringify({ id: mid, method, params }))
  })

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url })
await sleep(waitMs)

/*
  seed：灌数据脚本，通常会 location.reload()。
  重载后要等页面重新就绪，否则测量拿到的是白屏。
*/
if (seedPath && existsSync(seedPath)) {
  const r = await send('Runtime.evaluate', {
    expression: `(async () => { ${readFileSync(seedPath, 'utf8')} })()`,
    awaitPromise: true, returnByValue: true,
  })
  if (r.result?.value === 'reloaded') {
    for (let i = 0; i < 40; i++) {
      await sleep(250)
      try {
        const ready = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true })
        if (ready.result?.value === 'complete') break
      } catch { /* 重载期间上下文失效 */ }
    }
    await sleep(waitMs)
  }
}

// 可选：先在页面里跑一段脚本（比如点开弹层），再测量
if (scriptPath && existsSync(scriptPath)) {
  await send('Runtime.evaluate', {
    expression: `(async () => { ${readFileSync(scriptPath, 'utf8')} })()`,
    awaitPromise: true,
    returnByValue: true,
  })
  await sleep(500)
}

const rect = await send('Runtime.evaluate', {
  expression: `(() => { const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return null
    const r = el.getBoundingClientRect()
    // 内缩 25%，避开圆角、边框和卡片自身内容
    return { x: r.x + r.width * 0.25, y: r.y + r.height * 0.25,
             w: r.width * 0.5, h: r.height * 0.5 } })()`,
  returnByValue: true,
})
const r = rect.result?.value
if (!r) { console.error('找不到元素：', selector); chrome.kill(); process.exit(1) }

const shot = await send('Page.captureScreenshot', {
  format: 'png',
  clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 },
})

// 把截图传回页面，用 OffscreenCanvas 算像素标准差
const analyze = await send('Runtime.evaluate', {
  expression: `(async () => {
    const bin = atob(${JSON.stringify(shot.data)})
    const buf = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
    const bmp = await createImageBitmap(new Blob([buf], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const ctx = c.getContext('2d')
    ctx.drawImage(bmp, 0, 0)
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data
    const g = []
    for (let i = 0; i < d.length; i += 4) g.push(0.2126*d[i] + 0.7152*d[i+1] + 0.0722*d[i+2])
    const mean = g.reduce((a, b) => a + b, 0) / g.length
    const varr = g.reduce((a, b) => a + (b - mean) ** 2, 0) / g.length
    return JSON.stringify({ size: [bmp.width, bmp.height], mean: +mean.toFixed(2), std: +Math.sqrt(varr).toFixed(2) })
  })()`,
  awaitPromise: true,
  returnByValue: true,
})

console.log(selector, '→', analyze.result?.value)
ws.close()
chrome.kill()
process.exit(0)
