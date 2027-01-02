# H2Tab

带 WebDAV 同步的新标签页书签扩展，支持 Chrome、Edge 和可安装扩展的 Android 浏览器。

## 概览

<img width="1440" height="1000" alt="step2" src="https://github.com/user-attachments/assets/b8c6a73e-78a6-4267-98b3-b7063975002f" />

## 使用方法

### 电脑安装

1. 下载并解压安装包，或按下面的方法自行构建。
2. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压出的目录。
4. 新开一个标签页，即进入 H2Tab。

### 手机安装（Android）

1. 把 CRX 文件传到手机。
2. 用支持扩展的浏览器打开该文件并确认安装。Bare 可在地址栏输入文件路径打开，例如 `file:///sdcard/Download/H2Tab-0.1.4.crx`。
3. 新开一个标签页，即进入 H2Tab。

升级时使用同一签名的 CRX，本机数据会保留。

### 基本操作

| 操作 | 方法 |
|---|---|
| 添加书签 | 导航菜单 →「添加书签」，或工具栏弹窗、网页右键「保存到 H2Tab」 |
| 整理书签 | 右键书签可置顶、归档、删除；拖拽可调整位置 |
| 添加小组件 | 导航菜单 →「添加组件」 |
| 筛选标签 | 电脑在左侧导航栏选择，手机在左上角菜单中选择 |
| 修改外观 | 导航菜单 →「设置」，可调主题、壁纸、卡片透明度等 |

### 同步

1. 打开「设置」→「同步」，填写服务器地址、用户名、密码和远端目录。
2. 点击「测试连接」，通过后勾选「启用同步」并保存。

| 服务 | 服务器地址 |
|---|---|
| 坚果云 | `https://dav.jianguoyun.com/dav` |
| Nextcloud | `https://你的域名/remote.php/dav/files/用户名` |
| 群晖 | `https://你的域名:5006` |
| Alist | `http://你的地址:5244/dav` |

> 坚果云须使用「应用密码」，在账户设置的安全选项中添加。

同步范围包括书签、标签、文件夹、小组件、外观设置、布局和本地壁纸。启用后，修改保存时会自动同步，也可以设置定时同步。多台设备填写相同的目录即可互相同步。

### 加密备份

填写「同步加密口令」后，上传前会在本机加密。口令只保存在本机，丢失后无法恢复云端数据，请妥善保存。所有设备需使用 0.1.2 及以上版本，并填写相同的目录和口令。

如果原目录里已有未加密的备份，请改用一个新的远端目录。

### AI 打标签

在「设置」→「AI」中选择服务商并填写 API Key。未配置时改用规则打标签。

## 二次开发

### 环境

- Node.js
- pnpm

### 常用命令

```bash
pnpm install     # 安装依赖
pnpm dev         # 启动开发服务器，可在浏览器直接预览
pnpm typecheck   # 类型检查
pnpm test        # 运行测试
pnpm build       # 构建到 dist/
pnpm zip         # 构建 release/tabmark-x.y.z.zip（需先 build）
```

窄屏布局在 640px 以下生效，把浏览器窗口缩窄即可预览手机版。

### 目录结构

```
src/
├── background/    service worker：消息路由、同步调度、右键菜单
├── newtab/        新标签页
├── popup/         工具栏弹窗
├── options/       设置页
├── components/    界面组件
└── lib/
    ├── db/        本地数据库（IndexedDB）
    ├── sync/      同步引擎、合并规则、备份加密
    ├── webdav/    WebDAV 客户端
    ├── settings.ts  设置读写
    └── ai/        AI 打标签
```

### 调试扩展

1. 执行 `pnpm build`。
2. 打开 `chrome://extensions`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择 `dist` 目录。
4. 修改代码后重新构建，再在扩展页点击「重新加载」。

### 测试

```bash
pnpm test
```

同步的端到端测试需要先启动本地 WebDAV 服务：

```bash
node scripts/mock-webdav.mjs &
pnpm test
```

未启动时，这些用例会自动跳过。

### 发布新版本

1. 把 `manifest.json` 和 `package.json` 的 `version` 改成新版本号，提交并推送。
2. 推送同名标签，例如 `git tag v0.1.5 && git push origin v0.1.5`。

GitHub Actions 会自动测试、构建，并把签名的 `H2Tab-x.y.z.crx` 和 `tabmark-x.y.z.zip` 发布到 Release。

签名私钥保存在仓库的 Actions 密钥 `CRX_PRIVATE_KEY` 中。私钥决定扩展 ID，更换后已安装的扩展无法直接覆盖升级。

### 本机打包 CRX

```bash
pnpm build
node scripts/pack-crx.mjs --key 私钥路径 --out release/H2Tab-x.y.z.crx
```

## 许可证

MIT
