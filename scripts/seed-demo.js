// 注入脚本：往 tabmark 的 IndexedDB 里灌测试数据，并设置几组不同色调的组件。
// 由 scripts/dev-shot.mjs 作为第 5 个参数传进来执行。
const now = new Date().toISOString()

const open = () =>
  new Promise((res, rej) => {
    const req = indexedDB.open('tabmark')
    req.onsuccess = () => res(req.result)
    req.onerror = () => rej(req.error)
  })

const db = await open()

const tx = (stores, mode, fn) =>
  new Promise((res, rej) => {
    const t = db.transaction(stores, mode)
    let out
    t.oncomplete = () => res(out)
    t.onerror = () => rej(t.error)
    const result = fn(t)
    if (result !== undefined) out = result
  })

// 清掉旧数据，保证每次截图一致
await tx(['bookmarks', 'tabGroups'], 'readwrite', (t) => {
  t.objectStore('bookmarks').clear()
  t.objectStore('tabGroups').clear()
})

const icons = ['github', 'google', 'youtube', 'reddit', 'wikipedia', 'stackoverflow']
const titles = [
  ['GitHub', 'https://github.com'],
  ['Google', 'https://google.com'],
  ['YouTube', 'https://youtube.com'],
  ['Reddit', 'https://reddit.com'],
  ['Wikipedia', 'https://wikipedia.org'],
  ['Stack Overflow', 'https://stackoverflow.com'],
]

const marks = titles.map(([title, url], i) => ({
  id: `bm-test-${i}`,
  url,
  title,
  tags: i % 2 ? ['工具'] : ['阅读'],
  isPinned: i === 0,
  isArchived: false,
  clickCount: i * 3,
  position: (i + 1) * 1000,
  createdAt: now,
  updatedAt: now,
}))

// 一个文件夹，装两条
const group = {
  id: 'grp-test',
  title: '开发工具',
  createdAt: now,
  updatedAt: now,
}
marks.push(
  {
    id: 'bm-in-1',
    url: 'https://developer.mozilla.org',
    title: 'MDN',
    tags: ['文档'],
    isPinned: false,
    isArchived: false,
    clickCount: 1,
    position: 8000,
    groupId: 'grp-test',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'bm-in-2',
    url: 'https://vitejs.dev',
    title: 'Vite',
    tags: ['文档'],
    isPinned: false,
    isArchived: false,
    clickCount: 2,
    position: 9000,
    groupId: 'grp-test',
    createdAt: now,
    updatedAt: now,
  }
)

await tx(['bookmarks', 'tabGroups'], 'readwrite', (t) => {
  for (const m of marks) t.objectStore('bookmarks').put(m)
  t.objectStore('tabGroups').put(group)
})

// 三组组件：分别 auto / light / dark
const grid = {
  widgets: [
    { id: 'w-clock', type: 'clock', tone: 'auto' },
    { id: 'w-note-light', type: 'note', tone: 'light' },
    { id: 'w-todo-dark', type: 'todo', tone: 'dark' },
    { id: 'w-capture', type: 'capture', tone: 'auto' },
  ],
  layout: {
    'widget:w-clock': { w: 2, h: 1, order: 1 },
    'widget:w-note-light': { w: 2, h: 1, order: 2 },
    'widget:w-todo-dark': { w: 2, h: 1, order: 3 },
    'widget:w-capture': { w: 2, h: 1, order: 4 },
  },
  columns: 0,
  hideWidgets: false,
}
localStorage.setItem('config.grid', JSON.stringify(grid))

// 开个浅色壁纸，方便看出「强制浅色 vs 强制深色」的差别
const appearance = JSON.parse(localStorage.getItem('config.appearance') || '{}')
localStorage.setItem(
  'config.appearance',
  JSON.stringify({
    ...appearance,
    theme: 'light',
    // 用一张偏暗的渐变，这样 auto 会是白玻璃、light 是白卡、dark 是黑卡
    wallpaper: {
      type: 'url',
      url: 'data:image/svg+xml;base64,' +
        btoa(
          `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">
             <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
               <stop offset="0" stop-color="#1e293b"/>
               <stop offset="1" stop-color="#4c1d95"/>
             </linearGradient></defs>
             <rect width="400" height="300" fill="url(#g)"/>
             <circle cx="320" cy="60" r="90" fill="#f59e0b" opacity=".55"/>
           </svg>`
        ),
    },
    wallpaperDim: 0,
  })
)

db.close()
setTimeout(() => location.reload(), 50)
return 'reloaded'
