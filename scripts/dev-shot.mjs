/**
 * 开发期截图 / 交互验证脚本（不参与打包）。
 *
 * 为什么不用 puppeteer：项目只装了 ws，为了截几张图再拉一个几十 MB 的
 * 依赖不划算。直接用 CDP 的 HTTP + WebSocket 就够——启动一个带
 * --remote-debugging-port 的无头 Chrome，连上 target，Page.captureScreenshot。
 *
 * 用法：
 *   node scripts/dev-shot.mjs <url> <输出文件> [等待毫秒] [脚本文件]
 * 脚本文件里可以写一段在页面里执行的 JS（如点开菜单），执行后再截图。
 */
import { spawn } from 'node:child_process'
import { writeFileSync, readFileSync, existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

// 通过环境变量覆盖，不同系统和安装方式下 Chrome 的路径不一样
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'

const [, , url, out, waitArg, scriptPath, profileArg, afterPath, preloadPath, viewportWidth] = process.argv
if (!url || !out) {
  console.error(
    '用法: node scripts/dev-shot.mjs <url> <out.png> [waitMs] [script.js] [profileDir] [afterReload.js] [preload.js]'
  )
  process.exit(1)
}
const waitMs = Number(waitArg ?? 2500)

// profileDir 传同一个目录可以在多次运行之间保留 IndexedDB / localStorage，
// 用于「先灌数据、再探针、再截图」这种分步验证
const profile = profileArg || mkdtempSync(join(tmpdir(), 'H2Tab-shot-'))
const port = 9333 + Math.floor(Math.random() * 200)

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,1000',
  ],
  { stdio: 'ignore' }
)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 等 devtools 端口就绪 */
async function targets() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page')
      if (page) return page
    } catch {
      /* 还没起来 */
    }
    await sleep(250)
  }
  throw new Error('CDP 端口没起来')
}

const page = await targets()
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false })

let id = 0
const pending = new Map()
ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString())
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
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
const mobileWidth = Number(viewportWidth)
await send('Emulation.setDeviceMetricsOverride', {
  width: Number.isInteger(mobileWidth) && mobileWidth >= 320 ? mobileWidth : 1440,
  height: 1000,
  deviceScaleFactor: 1,
  mobile: Number.isInteger(mobileWidth) && mobileWidth >= 320,
})
/*
  preload：在页面任何脚本之前注入，用来 mock 扩展 API（chrome.bookmarks 之类）。
  必须用 addScriptToEvaluateOnNewDocument —— 页面自己的脚本先跑，
  等 Runtime.evaluate 时 React 早就把 API 存在与否判断完了。
*/
if (preloadPath && existsSync(preloadPath)) {
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: readFileSync(preloadPath, 'utf8'),
  })
}

await send('Page.navigate', { url })
await sleep(waitMs)

if (scriptPath && existsSync(scriptPath)) {
  const code = readFileSync(scriptPath, 'utf8')
  const r = await send('Runtime.evaluate', {
    expression: `(async () => { ${code} })()`,
    awaitPromise: true,
    returnByValue: true,
  })
  if (r.exceptionDetails) console.error('脚本报错：', JSON.stringify(r.exceptionDetails))
  else if (r.result?.value !== undefined) console.log('脚本返回：', JSON.stringify(r.result.value))

  /*
    脚本里如果调了 location.reload()，会给出一句 "reloaded"。
    这时页面正在重载，固定 sleep 会拍到白屏，所以改成轮询 document.readyState。
  */
  const reloaded = r.result?.value === 'reloaded'
  if (reloaded) {
    for (let i = 0; i < 40; i++) {
      await sleep(250)
      try {
        const ready = await send('Runtime.evaluate', {
          expression: 'document.readyState',
          returnByValue: true,
        })
        if (ready.result?.value === 'complete') break
      } catch {
        /* 重载期间上下文会短暂失效 */
      }
    }
    await sleep(waitMs)

    /*
      afterReload：reload 之后才跑的脚本（探针）。
      必须在同一个 Chrome 实例里跑——Chrome 被 kill 时 localStorage 的
      LevelDB 可能还没落盘，分两次启动拿不到上一次写的设置。
      IndexedDB 有事务保证所以书签没事，但外观配置全在 localStorage 里。
    */
    if (afterPath && existsSync(afterPath)) {
      const afterCode = readFileSync(afterPath, 'utf8')
      const r2 = await send('Runtime.evaluate', {
        expression: `(async () => { ${afterCode} })()`,
        awaitPromise: true,
        returnByValue: true,
      })
      if (r2.exceptionDetails) console.error('探针报错：', JSON.stringify(r2.exceptionDetails))
      else console.log('探针返回：', r2.result?.value)
      await sleep(400)
    }
  } else {
    await sleep(700)
  }
}

const shot = await send('Page.captureScreenshot', { format: 'png' })
writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log('已截图：', out)

ws.close()
chrome.kill()
process.exit(0)
