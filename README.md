# H2Tab

WebDAV 双向同步的新标签页书签管理器，Chrome / Edge 扩展。

数据完全存在你自己的 WebDAV 服务器上，不经过任何第三方。


## 概览：

<img width="1440" height="1000" alt="step2" src="https://github.com/user-attachments/assets/b8c6a73e-78a6-4267-98b3-b7063975002f" />


---

## 为什么是扩展而不是网页

WebDAV 服务器（坚果云、Nextcloud、群晖）基本都不返回 CORS 头，网页里的 `fetch` 会被浏览器直接拦掉，`PROPFIND` 这类非简单请求还会额外触发预检、更加过不去。

浏览器扩展声明了 `host_permissions` 之后，**service worker 发起的跨域请求不受 CORS 限制**。所以「纯前端 + WebDAV」这个组合，只有扩展这一种载体能落地。

---

## 为什么不用 Rust

Manifest V3 的约束是硬的：

- 界面层只能是 Web 技术（HTML/CSS/DOM），Rust 编出来的 WASM 没有 DOM 访问能力
- `extension_pages` 的 CSP 下限就是 `script-src 'self' 'wasm-unsafe-eval'`，不允许远程代码，WASM 只能打包进扩展
- 对书签管理这种计算量（排序、过滤、文本处理）Rust 没有性能收益，却要背上 wasm-pack 构建链、1~2MB 体积、双 target 调试成本

所以是 TypeScript + React。Rust 真正合适的场景是独立同步守护进程（跑在 NAS 上）或 Tauri 桌面端，不在扩展里。

---

## 功能

**新标签页（`chrome_url_overrides.newtab`）**
- 全屏壁纸：本地上传（自动压缩）/ 图片地址 / Bing 每日一图 / 纯渐变，可调暗化强度
- 顶部信息区：时间段问候语 + 大时钟 + 公历农历 + 每日一言（内置古诗文，离线可用）
- 图标网格：书签以应用磁贴呈现，用站点真实 favicon，取不到时退回域名首字母 + 稳定渐变色
- 搜索框：左侧可切换 Bing / Google / 百度 / DuckDuckGo；输入匹配本地书签回车直接打开，否则走网络搜索
- 左侧图标导航：标签筛选、添加、同步、设置
- 底部 dock：置顶书签快捷入口
- 右键菜单：置顶 / 归档 / 删除 / 新标签页打开
- 另有列表 / 极简两种紧凑视图可选

**工具栏弹窗**
- 一键保存当前页，预填标题
- AI 推荐标签（可手动增删）
- 已存提示，避免重复

**右键菜单**
- 「保存到 H2Tab」，支持选中链接保存

**同步**
- WebDAV 双向同步，逐条按 `updatedAt` 合并
- 同步范围：书签、标签、文件夹、小组件（含便签正文、待办清单）、
  外观设置、图标与组件布局、本地壁纸
- 软删除（墓碑）机制，删除能正确传播、书签不会复活
- 定时自动同步（15 分钟 / 30 分钟 / 1 小时 / 3 小时 / 关闭）
- 远端按日留存历史快照
- 导入 / 导出 JSON

**AI 打标签**
- 走 OpenAI 兼容协议，内置 DeepSeek / 智谱 / 硅基流动 / OpenAI / Ollama 预设
- 未配置或调用失败时自动降级为规则打标签（域名 + 标题切词），功能不中断

---

## 开发

```bash
pnpm install
pnpm dev        # Vite 开发服务器，新标签页可在浏览器直接看
pnpm typecheck  # 类型检查
pnpm test       # 合并引擎单测
pnpm build      # 构建到 dist/
pnpm zip        # 打包成 release/tabmark-x.y.z.zip
```

### 加载到浏览器

1. `pnpm build`
2. 打开 `chrome://extensions`
3. 右上角开启「开发者模式」
4. 「加载已解压的扩展程序」→ 选择 `dist` 目录

---

## 配置同步

设置页（`chrome://extensions` → H2Tab → 扩展选项）→ 同步：

| 服务 | 服务器地址 |
|---|---|
| 坚果云 | `https://dav.jianguoyun.com/dav` |
| Nextcloud | `https://你的域名/remote.php/dav/files/用户名` |
| 群晖 | `https://你的域名:5006` |
| Alist | `http://你的地址:5244/dav` |

> 坚果云必须用「应用密码」而非登录密码：账户设置 → 安全选项 → 添加应用密码。

填好后点「测试连接」验证，再勾选「启用同步」。

---

## 架构

```
src/
├── background/        service worker
│   └── index.ts       消息路由、定时同步、右键菜单
├── lib/
│   ├── types.ts       数据模型
│   ├── settings.ts    配置读写（chrome.storage）
│   ├── ui.ts          共用工具
│   ├── db/db.ts       IndexedDB（Dexie）
│   ├── webdav/
│   │   └── client.ts  PROPFIND / GET / PUT / MKCOL
│   ├── sync/
│   │   ├── merge.ts   逐条合并引擎
│   │   ├── engine.ts  同步主流程
│   │   └── merge.test.ts
│   ├── ai/tagger.ts   OpenAI 兼容 + 规则降级
│   ├── lunar.ts       农历换算（1900-2100 压缩年历表）
│   ├── quote.ts       每日一言 + 问候语
│   ├── search.ts      搜索引擎配置
│   ├── wallpaper.ts   壁纸压缩与加载
│   └── hooks/         useTheme / useLibrary
├── newtab/            新标签页
├── popup/             工具栏弹窗
└── options/           设置页
```

### 同步策略

不用「整文件后写覆盖」，因为那会导致「设备 A 加书签、设备 B 改标题」时先上传的一端整批丢失。

改为按实体逐条比较 `updatedAt`：

| 情形 | 处理 |
|---|---|
| 只在本地 | 保留，推送到远端 |
| 只在远端 | 拉取到本地 |
| 两侧都有，时间不同 | 较新者胜，记为冲突 |
| 两侧都有，时间相同 | 视为同一版本 |
| 一侧删除、一侧修改 | 以修改时间较新者为准 |

删除用软删除（`deletedAt` 时间戳）而非物理删除，墓碑参与合并，这样删除能正确传播。超过 30 天的墓碑在同步时清理。

**设置与布局的合并规则不同**，所以单独处理：

- 外观设置按**字段**拆成一条一项（`appearance.theme`、`appearance.widgetBlur`…），
  各自带时间戳。整对象同步会导致「A 改主题、B 改模糊」时后同步的一方
  把对方改动整个盖掉；拆开后两种改动都能留下。
- 布局只补本机没有的项，**不覆盖本机已有顺序**——屏幕尺寸因人而异，
  硬搬另一台机器的格子只会让本机错位。
- 新设备首次接入已有远端时，以远端为准（本机那些「设置」只是默认值）；
  远端为空时才以本机为准。
- 壁纸图片走独立文件 `wallpapers/<id>.jpg`，不塞进主快照——
  压缩后仍有 300-600KB，放进 JSON 会让每次同步的读写都变慢。

---

## 构建产物说明

Service worker 单独跑一次 Vite 构建（见 `vite.config.ts` 的 `buildBackground`）。

原因：和页面放在同一次构建里时，Rollup 会把 SW 与页面共用的 lib 抽成独立 chunk，SW 变成 `import ... from "./assets/settings-xxxx.js"` 的形式。这虽然能跑，但 MV3 的 SW 会被浏览器随时休眠唤醒，每次都要多解析一个带 hash 的外部模块；一旦那个 chunk 因重新构建而失配，SW 直接起不来且难以排查。

独立构建 + `inlineDynamicImports` 得到完全自包含的 `background.js`（约 188KB，主要来自内联的 Dexie）。

---

## 测试

```bash
pnpm test
```

覆盖合并引擎的 13 个用例，包括：

- 两台设备各改不同书签，两条修改都不丢失（整文件覆盖会丢的典型场景）
- 本地删除传播到远端，书签不复活
- 一侧删除、一侧修改时取较新者
- 墓碑保留期清理

---

## 许可证

MIT
