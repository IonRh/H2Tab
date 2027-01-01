import { defineConfig, build, type Plugin } from 'vite'
import react from '@vitejs/plugin-react-swc'
import { resolve } from 'node:path'
import { copyFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs'

const root = import.meta.dirname

/**
 * 构建后把 manifest.json 和静态图标拷进 dist。
 * 扩展必须把 manifest 放在产物根目录，Vite 默认不会处理它。
 */
function copyExtensionAssets() {
  return {
    name: 'copy-extension-assets',
    closeBundle() {
      const dist = resolve(root, 'dist')

      // manifest.json
      const manifestSrc = resolve(root, 'manifest.json')
      if (existsSync(manifestSrc)) {
        copyFileSync(manifestSrc, resolve(dist, 'manifest.json'))
      }

      // 图标目录原样拷贝
      const iconsSrc = resolve(root, 'public', 'icons')
      const iconsDest = resolve(dist, 'icons')
      if (existsSync(iconsSrc)) {
        mkdirSync(iconsDest, { recursive: true })
        for (const f of readdirSync(iconsSrc)) {
          copyFileSync(resolve(iconsSrc, f), resolve(iconsDest, f))
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), copyExtensionAssets(), buildBackground()],

  /*
    开发期代理：浏览器里直接开 dev server 时，WebDAV 服务器
    （如本地的 scripts/mock-webdav.mjs）通常不返回 CORS 头，
    fetch 会被浏览器拦掉，同步功能没法在预览里验证。
    走 Vite 同源代理绕开。

    只在 dev server 生效，构建产物里没有这段——扩展本身声明了
    host_permissions，service worker 发起的请求不受 CORS 限制。
  */
  server: {
    proxy: {
      '/__dav': {
        target: process.env.DAV_TARGET ?? 'http://127.0.0.1:8532',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/__dav/, ''),
      },
    },
  },

  resolve: {
    alias: {
      '@': resolve(root, 'src'),
    },
  },

  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // 扩展不允许远程代码，内联小资源更省事
    assetsInlineLimit: 4096,
    rollupOptions: {
      input: {
        // 三个页面入口：新标签页、工具栏弹窗、设置页
        newtab: resolve(root, 'src', 'newtab', 'index.html'),
        popup: resolve(root, 'src', 'popup', 'index.html'),
        options: resolve(root, 'src', 'options', 'index.html'),
        // service worker 不放在这里，见下方 buildBackground()
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        // React 单独成块，三个页面共享，避免重复打包
        manualChunks: (id) => {
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
            return 'react-vendor'
          }
          return undefined
        },
      },
    },
  },
})

/**
 * service worker 单独跑一次构建。
 *
 * 为什么不和页面放在同一个 build 里：Rollup 会把 SW 与页面共用的 lib
 * （settings / db / engine）自动抽成独立 chunk，SW 于是变成
 * `import ... from "./assets/settings-xxxx.js"` 的形式。这虽然能跑，
 * 但 MV3 的 SW 会被浏览器随时休眠唤醒，每次都要多解析一个带 hash 的外部模块；
 * 一旦那个 chunk 因为重新构建而失配，SW 直接起不来且难以排查。
 *
 * 独立构建 + inlineDynamicImports 能得到一个完全自包含的 background.js。
 */
function buildBackground(): Plugin {
  return {
    name: 'build-background',
    apply: 'build',
    async closeBundle() {
      await build({
        configFile: false,
        root,
        resolve: { alias: { '@': resolve(root, 'src') } },
        build: {
          outDir: resolve(root, 'dist'),
          emptyOutDir: false, // 不要清掉页面产物
          target: 'es2022',
          minify: 'esbuild',
          lib: {
            entry: resolve(root, 'src', 'background', 'index.ts'),
            formats: ['es'],
            fileName: () => 'background.js',
          },
          rollupOptions: {
            output: {
              // 把动态 import 一并内联，产物只有这一个文件
              inlineDynamicImports: true,
            },
          },
        },
      })
    },
  }
}
