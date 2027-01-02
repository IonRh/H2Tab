import { useEffect, useState } from 'react'
import {
  Cloud,
  Sparkles,
  Palette,
  Wallpaper as WallpaperIcon,
  Check,
  Loader2,
  AlertCircle,
  Download,
  Database,
} from 'lucide-react'
import { getSearchEngine, isSearchTemplate, searchEngines } from '../lib/search'
import { useTheme } from '../lib/hooks/useTheme'
import { patchAppearance } from '../lib/appearance'
import { WallpaperSettings } from '../components/WallpaperSettings'
import {
  getSyncConfig,
  getAIConfig,
  getAppearance,
  getDeviceInfo,
  saveSyncConfig,
  saveAIConfig,
  DEFAULT_SYNC,
  DEFAULT_AI,
  DEFAULT_APPEARANCE,
  getGrid,
  saveGrid,
} from '../lib/settings'
import { sendMessage, relativeTime } from '../lib/ui'
import { db } from '../lib/db/db'
import type { SyncConfig, AIConfig, AppearanceConfig, DeviceInfo, WidgetState } from '../lib/types'
import type { LayoutMap } from '../lib/grid/layout'

export type SettingsTab = 'sync' | 'ai' | 'appearance' | 'wallpaper'

/** 独立设置页：浏览器扩展的 options 入口 */
export function App() {
  return (
    <div className="min-h-screen" style={{ background: 'var(--background)' }}>
      <div className="max-w-3xl mx-auto px-6 py-10">
        <header className="mb-8">
          <h1 className="text-2xl font-semibold">H2Tab 设置</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--muted-foreground)' }}>
            数据完全存在你自己的 WebDAV 服务器上，不经过任何第三方。
          </p>
        </header>

        <SettingsContent initialTab="sync" />
      </div>
    </div>
  )
}

/**
 * 设置内容主体：独立设置页和右侧设置浮窗共用。
 * 只有挂载时才读取各配置，所以不会拖慢新标签页首屏。
 */
export function SettingsContent({
  initialTab = 'appearance',
  onImported,
}: {
  initialTab?: SettingsTab
  /** 导入 JSON 完成后回调，宿主页面用它刷新书签列表 */
  onImported?: () => void
}) {
  // useTheme 是存储的真源：浮窗打开期间其它入口改了外观（或本页写入落盘），
  // 都要把变化同步进本组件的 state，否则滑块和选中态会停在世界旧值上
  const liveAppearance = useTheme()

  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const [loaded, setLoaded] = useState(false)

  const [sync, setSync] = useState<SyncConfig>(DEFAULT_SYNC)
  const [ai, setAi] = useState<AIConfig>(DEFAULT_AI)
  const [appearance, setAppearance] = useState<AppearanceConfig>(DEFAULT_APPEARANCE)
  const [device, setDevice] = useState<DeviceInfo | null>(null)
  const [counts, setCounts] = useState({ bookmarks: 0, tags: 0 })

  // 浮窗里从 Dock 的壁纸按钮进来时，父级会直接指定要看的分类
  useEffect(() => setTab(initialTab), [initialTab])

  useEffect(() => {
    if (liveAppearance) setAppearance(liveAppearance)
  }, [liveAppearance])

  useEffect(() => {
    let alive = true
    Promise.all([
      getSyncConfig(),
      getAIConfig(),
      getAppearance(),
      getDeviceInfo(),
      db.bookmarks.count(),
      db.tags.count(),
    ]).then(([s, a, ap, d, bc, tc]) => {
      if (!alive) return
      setSync(s)
      setAi(a)
      setAppearance(ap)
      setDevice(d)
      setCounts({ bookmarks: bc, tags: tc })
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [])

  if (!loaded) {
    return (
      <div className="min-h-[300px] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--muted-foreground)' }} />
      </div>
    )
  }

  return (
    <>
      {/* 标签切换 */}
      <div className="flex gap-1 mb-6 border-b" role="tablist" aria-label="设置分类">
        <TabButton active={tab === 'sync'} onClick={() => setTab('sync')} icon={<Cloud className="w-4 h-4" />}>
          同步
        </TabButton>
        <TabButton active={tab === 'ai'} onClick={() => setTab('ai')} icon={<Sparkles className="w-4 h-4" />}>
          AI 标签
        </TabButton>
        <TabButton
          active={tab === 'appearance'}
          onClick={() => setTab('appearance')}
          icon={<Palette className="w-4 h-4" />}
        >
          外观
        </TabButton>
        <TabButton
          active={tab === 'wallpaper'}
          onClick={() => setTab('wallpaper')}
          icon={<WallpaperIcon className="w-4 h-4" />}
        >
          壁纸
        </TabButton>
      </div>

      <div role="tabpanel">
        {tab === 'sync' && (
          <SyncPanel
            config={sync}
            onChange={setSync}
            device={device}
            counts={counts}
            onSaved={(d) => setDevice(d)}
            onImported={onImported}
          />
        )}
        {tab === 'ai' && <AIPanel config={ai} onChange={setAi} />}
        {tab === 'appearance' && <AppearancePanel config={appearance} onChange={setAppearance} />}
        {tab === 'wallpaper' && (
          <WallpaperSettings
            config={appearance}
            onChange={(patch) => {
              // 滑块先乐观更新，拖动时不会回弹；存储层随后按最新配置合并
              setAppearance((prev) => ({ ...prev, ...patch }))
              return patchAppearance(patch)
            }}
          />
        )}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- 同步面板

function SyncPanel({
  config,
  onChange,
  device,
  counts,
  onSaved,
  onImported,
}: {
  config: SyncConfig
  onChange: (c: SyncConfig) => void
  device: DeviceInfo | null
  counts: { bookmarks: number; tags: number }
  onSaved: (d: DeviceInfo) => void
  onImported?: () => void
}) {
  const [testing, setTesting] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>()

  const update = (patch: Partial<SyncConfig>) => onChange({ ...config, ...patch })

  const test = async () => {
    setTesting(true)
    setMsg(undefined)
    try {
      const res = await sendMessage<{ ok: boolean; message: string }>({
        type: 'TEST_WEBDAV',
        config: {
          serverUrl: config.serverUrl,
          username: config.username,
          password: config.password,
          remotePath: config.remotePath,
        },
      })
      setMsg({ ok: res.ok, text: res.message })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setTesting(false)
    }
  }

  const save = async () => {
    await saveSyncConfig(config)
    // 自动同步间隔变了要重新排 alarm
    await sendMessage({ type: 'SET_AUTO_SYNC', minutes: config.autoSyncMinutes }).catch(() => {})
    setMsg({ ok: true, text: '已保存' })
    setTimeout(() => setMsg(undefined), 2000)
  }

  const syncNow = async () => {
    setSyncing(true)
    setMsg(undefined)
    try {
      await saveSyncConfig(config)
      const res = await sendMessage<{
        success?: boolean
        pulled?: number
        pushed?: number
        error?: string
        skipped?: boolean
        reason?: string
      }>({ type: 'SYNC_NOW' })

      if (res.skipped) {
        setMsg({ ok: false, text: res.reason ?? '同步未启用' })
      } else if (res.success) {
        setMsg({ ok: true, text: `同步完成：拉取 ${res.pulled} 条，推送 ${res.pushed} 条` })
      } else {
        setMsg({ ok: false, text: res.error ?? '同步失败' })
      }

      const d = await sendMessage<DeviceInfo>({ type: 'GET_DEVICE' })
      onSaved(d)
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-5">
      <Section
        title="WebDAV 连接"
        desc="支持坚果云、Nextcloud、群晖、Alist 等任何标准 WebDAV 服务"
      >
        <Hint>
          同步范围：书签、标签、文件夹、小组件（含便签正文与待办清单）、
          外观设置、图标与组件布局、本地壁纸。
          启用同步后，保存改动会自动同步。WebDAV 账号密码和 AI 密钥只留在本机，不会上传。
        </Hint>
        <Field label="服务器地址">
          <input
            value={config.serverUrl}
            onChange={(e) => update({ serverUrl: e.target.value })}
            placeholder="https://dav.jianguoyun.com/dav"
            className="input"
            spellCheck={false}
          />
          <Hint>坚果云填 https://dav.jianguoyun.com/dav，Nextcloud 填 https://你的域名/remote.php/dav/files/用户名</Hint>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="用户名">
            <input
              value={config.username}
              onChange={(e) => update({ username: e.target.value })}
              className="input"
              spellCheck={false}
            />
          </Field>
          <Field label="应用密码">
            <input
              type="password"
              value={config.password}
              onChange={(e) => update({ password: e.target.value })}
              className="input"
            />
          </Field>
        </div>
        <Hint>
          坚果云必须使用「应用密码」而非登录密码：账户设置 → 安全选项 → 添加应用密码
        </Hint>

        <Field label="远端目录">
          <input
            value={config.remotePath}
            onChange={(e) => update({ remotePath: e.target.value })}
            placeholder="/tabmark"
            className="input"
            spellCheck={false}
          />
        </Field>

        <Field label="同步加密口令（可选）">
          <input
            type="password"
            autoComplete="new-password"
            value={config.encryptionPassphrase ?? ''}
            onChange={(e) => update({ encryptionPassphrase: e.target.value })}
            placeholder="使用独立的长口令"
            className="input"
          />
          <Hint>填写后，快照、壁纸和历史备份会在本机加密再上传。首次启用请填写新的远端目录，各设备使用相同目录和口令。口令仅保存在本机，丢失后无法恢复云端备份。</Hint>
        </Field>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => update({ enabled: e.target.checked })}
            />
            启用同步
          </label>
          <span className="mx-2" style={{ color: 'var(--border)' }}>|</span>
          <label className="text-sm" style={{ color: 'var(--muted-foreground)' }}>
            定时同步
          </label>
          <select
            value={config.autoSyncMinutes}
            onChange={(e) => update({ autoSyncMinutes: Number(e.target.value) })}
            className="input w-auto"
          >
            <option value={0}>关闭</option>
            <option value={15}>每 15 分钟</option>
            <option value={30}>每 30 分钟</option>
            <option value={60}>每小时</option>
            <option value={180}>每 3 小时</option>
          </select>
        </div>

        <div className="flex gap-2 pt-1">
          <button onClick={test} disabled={testing} className="btn-ghost border">
            {testing && <Loader2 className="w-4 h-4 animate-spin" />}
            测试连接
          </button>
          <button onClick={save} className="btn-ghost border">
            保存
          </button>
          <button onClick={syncNow} disabled={syncing} className="btn-primary">
            {syncing && <Loader2 className="w-4 h-4 animate-spin" />}
            立即同步
          </button>
        </div>

        {msg && <Banner ok={msg.ok} text={msg.text} />}
      </Section>

      <Section title="状态">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Stat label="本地书签" value={String(counts.bookmarks)} />
          <Stat label="本地标签" value={String(counts.tags)} />
          <Stat label="上次同步" value={device?.lastSyncAt ? relativeTime(device.lastSyncAt) : '从未'} />
          <Stat
            label="同步状态"
            value={
              device?.lastSyncStatus === 'ok'
                ? '正常'
                : device?.lastSyncStatus === 'error'
                  ? '失败'
                  : '—'
            }
          />
        </div>
        {device?.lastSyncError && <Banner ok={false} text={device.lastSyncError} />}
        {device && (
          <p className="text-[11px] mt-2" style={{ color: 'var(--muted-foreground)' }}>
            设备 ID：{device.deviceId.slice(0, 8)}
          </p>
        )}
      </Section>

      <ImportExport onImported={onImported} />
    </div>
  )
}

// ---------------------------------------------------------------- 导入导出

function ImportExport({ onImported }: { onImported?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string>()

  const exportJson = async () => {
    setBusy(true)
    try {
      const [bookmarks, tags, tabGroups, tabGroupItems] = await Promise.all([
        db.bookmarks.toArray(),
        db.tags.toArray(),
        db.tabGroups.toArray(),
        db.tabGroupItems.toArray(),
      ])
      // 带上网格布局：否则导回另一台设备时，文件夹和书签的混排顺序会丢
      const grid = await getGrid()
      const payload = {
        schemaVersion: 2,
        deviceId: 'export',
        generatedAt: new Date().toISOString(),
        bookmarks,
        tags,
        tabGroups,
        tabGroupItems,
        grid,
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `h2tab-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      setNote('已导出')
    } finally {
      setBusy(false)
    }
  }

  const importJson = async (file: File) => {
    setBusy(true)
    setNote(undefined)
    try {
      const text = await file.text()
      const data = JSON.parse(text) as {
        bookmarks?: unknown[]
        tags?: unknown[]
        tabGroups?: unknown[]
        tabGroupItems?: unknown[]
        /** 旧版导出没有这个字段 */
        grid?: { layout?: LayoutMap; widgets?: WidgetState[] }
      }

      const bmCount = Array.isArray(data.bookmarks) ? data.bookmarks.length : 0
      if (bmCount === 0) {
        setNote('文件里没有书签')
        return
      }

      // 导入采用合并而非覆盖：同 ID 保留较新版本
      await db.transaction('rw', db.bookmarks, db.tags, db.tabGroups, db.tabGroupItems, async () => {
        for (const b of (data.bookmarks ?? []) as Array<{ id: string; updatedAt: string }>) {
          const existing = await db.bookmarks.get(b.id)
          if (!existing || existing.updatedAt < b.updatedAt) {
            await db.bookmarks.put(b as never)
          }
        }
        for (const t of (data.tags ?? []) as Array<{ id: string; updatedAt: string }>) {
          const existing = await db.tags.get(t.id)
          if (!existing || existing.updatedAt < t.updatedAt) {
            await db.tags.put(t as never)
          }
        }
        for (const g of (data.tabGroups ?? []) as Array<{ id: string; updatedAt: string }>) {
          const existing = await db.tabGroups.get(g.id)
          if (!existing || existing.updatedAt < g.updatedAt) {
            await db.tabGroups.put(g as never)
          }
        }
        for (const i of (data.tabGroupItems ?? []) as Array<{ id: string; updatedAt: string }>) {
          const existing = await db.tabGroupItems.get(i.id)
          if (!existing || existing.updatedAt < i.updatedAt) {
            await db.tabGroupItems.put(i as never)
          }
        }
      })

      // 布局单独合并：只补文件里有、本机还没有的项，不动本机已有顺序。
      // 这样「从别处导入的书签排在原位」不会打乱用户自己拖好的网格。
      const incoming = data.grid?.layout
      let layoutCount = 0
      if (incoming && typeof incoming === 'object') {
        const grid = await getGrid()
        const layout: LayoutMap = { ...grid.layout }
        for (const [tileId, span] of Object.entries(incoming)) {
          if (layout[tileId] || !span) continue
          layout[tileId] = span
          layoutCount++
        }
        if (layoutCount > 0) {
          await saveGrid({ ...grid, layout })
        }
      }

      setNote(
        layoutCount > 0
          ? `已导入 ${bmCount} 条书签，并恢复 ${layoutCount} 个图标的位置`
          : `已导入 ${bmCount} 条书签`
      )
      // 宿主页面（比如设置浮窗）拿到通知后立刻刷新书签列表，不用重开标签页
      onImported?.()
    } catch (e) {
      setNote(`导入失败：${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="导入导出" desc="导出的 JSON 可导入到其它设备，也可作为手动备份">
      <div className="flex gap-2">
        <button onClick={exportJson} disabled={busy} className="btn-ghost border">
          <Download className="w-4 h-4" />
          导出 JSON
        </button>
        <label className="btn-ghost border cursor-pointer">
          <Database className="w-4 h-4" />
          导入 JSON
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importJson(f)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      {note && (
        <p className="text-xs mt-2" style={{ color: 'var(--muted-foreground)' }}>
          {note}
        </p>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- AI 面板

function AIPanel({
  config,
  onChange,
}: {
  config: AIConfig
  onChange: (c: AIConfig) => void
}) {
  const [saved, setSaved] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string }>()

  const update = (patch: Partial<AIConfig>) => onChange({ ...config, ...patch })

  const save = async () => {
    await saveAIConfig(config)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const test = async () => {
    setTesting(true)
    setTestMsg(undefined)
    try {
      // 用一个假页面试跑，能拿到标签就说明配置可用
      const res = await sendMessage<{ tags: string[]; source: string; warning?: string }>({
        type: 'AI_TAGS',
        page: { url: 'https://react.dev/', title: 'React —— 用于构建 Web 界面的库' },
      })
      if (res.source === 'ai') {
        setTestMsg({ ok: true, text: `可用，返回标签：${res.tags.join('、')}` })
      } else {
        setTestMsg({ ok: false, text: res.warning ?? 'AI 未启用，已降级为规则推荐' })
      }
    } catch (e) {
      setTestMsg({ ok: false, text: (e as Error).message })
    } finally {
      setTesting(false)
    }
  }

  const presets = [
    { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    { name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' },
    { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    { name: '本地 Ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5' },
  ]

  return (
    <div className="space-y-5">
      <Section
        title="AI 自动打标签"
        desc="兼容 OpenAI 协议的服务都能用。不配置时退化为按域名和标题规则推荐。"
      >
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => update({ enabled: e.target.checked })}
          />
          启用 AI 打标签
        </label>

        <Field label="快速选择">
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button
                key={p.name}
                onClick={() => update({ baseUrl: p.baseUrl, model: p.model })}
                className="px-2.5 py-1 rounded text-xs border hover:bg-secondary transition-colors"
                style={{
                  borderColor: config.baseUrl === p.baseUrl ? 'var(--primary)' : 'var(--border)',
                  color: config.baseUrl === p.baseUrl ? 'var(--primary)' : 'var(--foreground)',
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
        </Field>

        <Field label="接口地址">
          <input
            value={config.baseUrl}
            onChange={(e) => update({ baseUrl: e.target.value })}
            className="input"
            spellCheck={false}
          />
        </Field>

        <Field label="API Key">
          <input
            type="password"
            value={config.apiKey}
            onChange={(e) => update({ apiKey: e.target.value })}
            placeholder="sk-..."
            className="input"
            spellCheck={false}
          />
        </Field>

        <Field label="模型">
          <input
            value={config.model}
            onChange={(e) => update({ model: e.target.value })}
            className="input"
            spellCheck={false}
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="最少标签数">
            <input
              type="number"
              min={1}
              max={8}
              value={config.minTags}
              onChange={(e) => update({ minTags: Number(e.target.value) })}
              className="input"
            />
          </Field>
          <Field label="最多标签数">
            <input
              type="number"
              min={1}
              max={8}
              value={config.maxTags}
              onChange={(e) => update({ maxTags: Number(e.target.value) })}
              className="input"
            />
          </Field>
        </div>

        <div className="flex gap-2 pt-1">
          <button onClick={test} disabled={testing} className="btn-ghost border">
            {testing && <Loader2 className="w-4 h-4 animate-spin" />}
            测试
          </button>
          <button onClick={save} className="btn-primary">
            {saved ? <Check className="w-4 h-4" /> : null}
            {saved ? '已保存' : '保存'}
          </button>
        </div>

        {testMsg && <Banner ok={testMsg.ok} text={testMsg.text} />}
      </Section>
    </div>
  )
}

// ---------------------------------------------------------------- 外观面板

function AppearancePanel({
  config,
  onChange,
}: {
  config: AppearanceConfig
  onChange: (c: AppearanceConfig) => void
}) {
  const [saved, setSaved] = useState(false)
  const presetColumns = [0, 5, 6, 7, 8].includes(config.gridColumns)
  const [editingColumns, setEditingColumns] = useState(false)
  const [columnInput, setColumnInput] = useState(String(config.gridColumns || 9))
  const customColumns = editingColumns || !presetColumns
  const columnCount = Number(columnInput)
  const validColumns = Number.isInteger(columnCount) && columnCount >= 1 && columnCount <= 20


  const update = async (patch: Partial<AppearanceConfig>) => {
    const next = { ...config, ...patch }
    // 先更新本地状态，滑块和开关即时跟手
    onChange(next)
    // 存储层按最新配置合并写入，连续拖动时不会用旧值覆盖其它字段
    await patchAppearance(patch)
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  return (
    <div className="space-y-5">
      <Section title="主题">
        <div className="flex gap-2">
          {(['auto', 'light', 'dark'] as const).map((t) => (
            <button
              key={t}
              onClick={() => update({ theme: t })}
              className="px-4 py-2 rounded-md border text-sm transition-colors"
              style={{
                borderColor: config.theme === t ? 'var(--primary)' : 'var(--border)',
                color: config.theme === t ? 'var(--primary)' : 'var(--foreground)',
              }}
            >
              {t === 'auto' ? '跟随系统' : t === 'light' ? '浅色' : '深色'}
            </button>
          ))}
        </div>
      </Section>

      <Section title="新标签页显示内容">
        <div className="space-y-1.5">
          <CheckRow
            checked={config.showClock}
            onChange={(v) => update({ showClock: v })}
            label="显示时钟"
          />
          <CheckRow
            checked={config.showGreeting}
            onChange={(v) => update({ showGreeting: v })}
            label="显示问候语"
            desc="按时间段显示「早上好」「晚上好」等"
          />
          <CheckRow
            checked={config.showLunarDate}
            onChange={(v) => update({ showLunarDate: v })}
            label="显示农历"
            desc="公历日期旁显示农历与闰月"
          />
          <CheckRow
            checked={config.showQuote}
            onChange={(v) => update({ showQuote: v })}
            label="显示每日一言"
            desc="内置古诗文，按日期固定，离线可用"
          />
        </div>

        <Field label="时钟格式">
          <Segmented
            value={config.clockFormat}
            options={[
              ['24h', '24 小时'],
              ['12h', '12 小时'],
            ]}
            onChange={(v) => update({ clockFormat: v as '24h' | '12h' })}
          />
        </Field>
      </Section>

      <Section title="书签视图">
        <Field label="布局">
          <Segmented
            value={config.viewMode}
            options={[
              ['grid', '图标网格'],
              ['card', '列表'],
              ['minimal', '极简'],
            ]}
            onChange={(v) => update({ viewMode: v as AppearanceConfig['viewMode'] })}
          />
        </Field>

        {config.viewMode === 'grid' && (
          <Field label="每行图标数">
            <Segmented
              value={customColumns ? 'custom' : String(config.gridColumns)}
              options={[
                ['0', '自动'],
                ['5', '5 个'],
                ['6', '6 个'],
                ['7', '7 个'],
                ['8', '8 个'],
                ['custom', '自定义'],
              ]}
              onChange={(v) => {
                if (v === 'custom') {
                  setEditingColumns(true)
                  return
                }
                setEditingColumns(false)
                void update({ gridColumns: Number(v) })
              }}
            />
            {customColumns && (
              <form className="mt-2 flex items-center gap-2" onSubmit={(e) => {
                e.preventDefault()
                if (validColumns) void update({ gridColumns: columnCount })
              }}>
                <input
                  className="input max-w-28"
                  type="number"
                  min={1}
                  max={20}
                  step={1}
                  required
                  aria-label="自定义每行图标数"
                  value={columnInput}
                  onChange={(e) => setColumnInput(e.target.value)}
                />
                <button type="submit" className="btn-primary">应用</button>
              </form>
            )}
            <Hint>自定义可设 1–20 列。窗口较窄时自动减少实际列数，不改变保存的设置。</Hint>
          </Field>
        )}

        {config.viewMode === 'grid' && (
          <Field label="图标大小">
            <Segmented
              value={config.iconSize ?? 'medium'}
              options={[
                ['small', '小'],
                ['medium', '中'],
                ['large', '大'],
              ]}
              onChange={(v) => update({ iconSize: v as AppearanceConfig['iconSize'] })}
            />
            <Hint>同时调整书签、文件夹和网格单格大小。小组件随网格缩放，跨格数量不变。</Hint>
          </Field>
        )}

        {config.viewMode === 'grid' && (
          <Field label={`图标模糊：${config.iconBlur ?? 0}`}>
            <input
              type="range"
              min={0}
              max={20}
              step={1}
              value={config.iconBlur ?? 0}
              onChange={(e) => update({ iconBlur: Number(e.target.value) })}
              className="w-full"
              aria-label="图标模糊强度"
            />
            <Hint>
              给每个书签图标加一层磨砂背景，模糊的是图标背后的内容，图标本身保持清晰。0 为不模糊（默认）。
            </Hint>
          </Field>
        )}

        {config.viewMode === 'grid' && (
          <Field label={`文件夹模糊：${config.folderBlur ?? 0}`}>
            <input
              type="range"
              min={0}
              max={20}
              step={1}
              value={config.folderBlur ?? 0}
              onChange={(e) => update({ folderBlur: Number(e.target.value) })}
              className="w-full"
              aria-label="文件夹模糊强度"
            />
            <Hint>单独调整文件夹磁贴的背景模糊，和图标分开设置。0 为不模糊（默认）。</Hint>
          </Field>
        )}

        {config.viewMode === 'grid' && (
          <Field label={`组件卡片模糊：${config.widgetBlur ?? 28}`}>
            <input
              type="range"
              min={0}
              max={60}
              step={1}
              value={config.widgetBlur ?? 28}
              onChange={(e) => update({ widgetBlur: Number(e.target.value) })}
              className="w-full"
              aria-label="组件卡片模糊强度"
            />
            <Hint>
              小组件背后那层背板的模糊强度。组件面积比图标大得多，同样的数值观感差别很明显，
              所以单独设。0 表示不模糊。
            </Hint>
          </Field>
        )}

        {config.viewMode === 'grid' && (
          <Field label={`组件卡片不透明度：${config.widgetOpacity ?? 62}`}>
            <input
              type="range"
              min={20}
              max={100}
              step={1}
              value={config.widgetOpacity ?? 62}
              onChange={(e) => update({ widgetOpacity: Number(e.target.value) })}
              className="w-full"
              aria-label="组件卡片不透明度"
            />
            <Hint>
              调低更透，能看见背后的壁纸；调高更像实心卡片。背景很花时调高一点更好读。
            </Hint>
          </Field>
        )}

        <Field label={`弹层不透明度：${config.dialogOpacity ?? 100}`}>
          <input
            type="range"
            min={50}
            max={100}
            step={1}
            value={config.dialogOpacity ?? 100}
            onChange={(e) => update({ dialogOpacity: Number(e.target.value) })}
            className="w-full"
            aria-label="弹层不透明度"
          />
          <Hint>
            打开文件夹、书签管理、添加组件这几个弹层的底色。100 是完全实底；
            调低能透出背后的壁纸和图标，同时会自动加一层模糊，
            避免背后清晰的内容跟弹层里的文字抢注意力。
          </Hint>
        </Field>

        <SearchEngineSettings config={config} update={update} />
      </Section>

      <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>
        壁纸来源、模糊和暗化强度在「壁纸」标签里设置，启用 WebDAV 同步后，壁纸也可在其他设备上恢复。
      </p>

      {saved && (
        <p className="text-xs" style={{ color: 'var(--success)' }}>
          已保存
        </p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- 通用组件

function TabButton({
  active,
  onClick,
  children,
  icon,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  icon: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 transition-colors -mb-px"
      style={{
        borderColor: active ? 'var(--primary)' : 'transparent',
        color: active ? 'var(--primary)' : 'var(--muted-foreground)',
      }}
    >
      {icon}
      {children}
    </button>
  )
}

function Section({
  title,
  desc,
  children,
}: {
  title: string
  desc?: string
  children: React.ReactNode
}) {
  return (
    <section className="card p-5 space-y-3">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {desc && (
          <p className="text-xs mt-0.5" style={{ color: 'var(--muted-foreground)' }}>
            {desc}
          </p>
        )}
      </div>
      {children}
    </section>
  )
}

function SearchEngineSettings({ config, update }: {
  config: AppearanceConfig
  update: (patch: Partial<AppearanceConfig>) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [template, setTemplate] = useState('')
  const [error, setError] = useState('')
  const custom = config.customSearchEngines ?? []
  const current = getSearchEngine(config.searchEngine, custom)

  return (
    <div className="space-y-3">
      <Field label="搜索引擎">
        <select className="input" value={current.id}
          onChange={(e) => void update({ searchEngine: e.target.value as AppearanceConfig['searchEngine'] })}>
          {searchEngines(custom).map((engine) => <option key={engine.id} value={engine.id}>{engine.name}</option>)}
        </select>
      </Field>
      {custom.length > 0 && (
        <ul className="divide-y rounded-lg border px-3">
          {custom.map((engine) => (
            <li key={engine.id} className="flex items-center gap-2 py-2 text-sm">
              <span className="flex-1 truncate" title={engine.urlTemplate}>{engine.name}</span>
              <button type="button" className="btn-ghost" aria-label={`移除搜索引擎：${engine.name}`}
                onClick={() => void update({
                  customSearchEngines: custom.filter((item) => item.id !== engine.id),
                  searchEngine: current.id === engine.id ? 'bing' : current.id,
                })}>移除</button>
            </li>
          ))}
        </ul>
      )}
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">添加自定义引擎</summary>
        <form className="mt-3 space-y-2" onSubmit={async (e) => {
          e.preventDefault()
          const label = name.trim()
          const urlTemplate = template.trim()
          if (!label || !isSearchTemplate(urlTemplate)) {
            setError('请输入名称，以及包含 {q} 的 HTTP 或 HTTPS 搜索网址。')
            return
          }
          if (custom.some((item) => item.urlTemplate === urlTemplate)) {
            setError('这个搜索网址已经添加过了。')
            return
          }
          try {
            await update({ customSearchEngines: [...custom, { id: `custom:${crypto.randomUUID()}`, name: label, urlTemplate }] })
            setName('')
            setTemplate('')
            setError('')
          } catch {
            setError('保存失败，请重试。')
          }
        }}>
          <Field label="名称"><input className="input" value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="搜索网址模板"><input className="input" value={template} required maxLength={2048}
            placeholder="https://example.com/search?q={q}" onChange={(e) => setTemplate(e.target.value)} /></Field>
          <Hint>用 {'{q}'} 代表搜索词。添加后，可在新标签页搜索框左侧切换。</Hint>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <button type="submit" className="btn-primary">添加引擎</button>
        </form>
      </details>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs mb-1" style={{ color: 'var(--muted-foreground)' }}>
        {label}
      </span>
      {children}
    </label>
  )
}

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] mt-1" style={{ color: 'var(--muted-foreground)' }}>
      {children}
    </p>
  )
}

function Banner({ ok, text }: { ok: boolean; text: string }) {
  return (
    <div
      className="flex items-start gap-2 px-3 py-2 rounded-md text-xs"
      style={{
        background: ok ? 'oklch(0.7 0.12 150 / 0.12)' : 'oklch(0.7 0.15 27 / 0.12)',
        color: ok ? 'var(--success)' : 'var(--destructive)',
      }}
    >
      {ok ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
      <span>{text}</span>
    </div>
  )
}

/** 分段选择器，外观设置里大量用到 */
function Segmented({
  value,
  options,
  onChange,
}: {
  value: string
  options: Array<[string, string]>
  onChange: (v: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, label]) => {
        const active = value === v
        return (
          <button
            key={v}
            onClick={() => onChange(v)}
            className="px-3 py-1.5 rounded-md border text-sm transition-colors"
            style={{
              borderColor: active ? 'var(--primary)' : 'var(--border)',
              background: active ? 'var(--primary)' : 'transparent',
              color: active ? 'var(--primary-foreground)' : 'var(--foreground)',
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

/** 带说明文字的勾选项 */
function CheckRow({
  checked,
  onChange,
  label,
  desc,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  desc?: string
}) {
  return (
    <label className="flex items-start gap-2 text-sm cursor-pointer py-0.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5"
      />
      <span>
        <span className="block">{label}</span>
        {desc && (
          <span className="block text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
            {desc}
          </span>
        )}
      </span>
    </label>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-3 py-2 rounded-md" style={{ background: 'var(--muted)' }}>
      <div className="text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
        {label}
      </div>
      <div className="text-sm font-medium mt-0.5">{value}</div>
    </div>
  )
}
