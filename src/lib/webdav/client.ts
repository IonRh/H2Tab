/**
 * 最小 WebDAV 客户端
 *
 * 只实现同步所需的四个动作：
 *   PROPFIND  检查文件是否存在 / 列目录
 *   GET       下载
 *   PUT       上传
 *   MKCOL     建目录
 *
 * 为什么必须在扩展后台跑：WebDAV 服务器普遍不返回 CORS 头，
 * 普通网页的 fetch 会被浏览器拦下。扩展声明了 host_permissions
 * 后，service worker 发起的跨域请求不受 CORS 限制。
 */

export interface WebDAVConfig {
  serverUrl: string
  username: string
  password: string
  remotePath: string
}

export interface WebDAVFileInfo {
  exists: boolean
  /** 最后修改时间，用于条件请求与变更检测 */
  lastModified?: string
  etag?: string
  size?: number
}

export class WebDAVError extends Error {
  constructor(
    message: string,
    public status?: number,
    public statusText?: string
  ) {
    super(message)
    this.name = 'WebDAVError'
  }
}

/** 把 serverUrl + remotePath + filename 拼成完整 URL，处理多余的斜杠 */
function buildUrl(config: WebDAVConfig, filename?: string): string {
  const base = config.serverUrl.replace(/\/+$/, '')
  const dir = config.remotePath.replace(/^\/+|\/+$/g, '')
  const parts = [base]
  if (dir) parts.push(dir)
  if (filename) parts.push(filename)
  return parts.join('/')
}

/** 目录 URL，WebDAV 的 MKCOL/PROPFIND 目录需要以 / 结尾 */
function buildDirUrl(config: WebDAVConfig): string {
  const url = buildUrl(config)
  return url.endsWith('/') ? url : `${url}/`
}

function authHeader(config: WebDAVConfig): string {
  // btoa 只接受 Latin-1，用户名/密码含中文时必须先转 UTF-8 字节
  const raw = `${config.username}:${config.password}`
  const bytes = new TextEncoder().encode(raw)
  let binary = ''
  bytes.forEach((b) => {
    binary += String.fromCharCode(b)
  })
  return `Basic ${btoa(binary)}`
}

function baseHeaders(config: WebDAVConfig): Record<string, string> {
  return {
    Authorization: authHeader(config),
  }
}

/** 把网络层异常翻译成人话 */
function translateError(e: unknown, action: string): WebDAVError {
  if (e instanceof WebDAVError) return e
  if (e instanceof TypeError) {
    // fetch 抛 TypeError 通常是网络不可达或被 CSP 拦截
    return new WebDAVError(
      `${action}失败：无法连接到服务器，请检查地址、网络或扩展权限`,
      0
    )
  }
  return new WebDAVError(`${action}失败：${(e as Error).message}`)
}

/**
 * 检查远端文件状态。
 * 文件不存在返回 { exists: false }，不算错误。
 */
export async function statFile(
  config: WebDAVConfig,
  filename: string
): Promise<WebDAVFileInfo> {
  const url = buildUrl(config, filename)
  let res: Response
  try {
    res = await fetch(url, {
      method: 'PROPFIND',
      headers: {
        ...baseHeaders(config),
        Depth: '0',
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:getlastmodified/>
    <d:getetag/>
    <d:getcontentlength/>
  </d:prop>
</d:propfind>`,
    })
  } catch (e) {
    throw translateError(e, '检查远端文件')
  }

  if (res.status === 404) return { exists: false }
  if (res.status === 401) {
    throw new WebDAVError('认证失败：用户名或密码错误', 401)
  }
  if (res.status >= 400) {
    throw new WebDAVError(
      `检查远端文件失败：${res.status} ${res.statusText}`,
      res.status,
      res.statusText
    )
  }

  const xml = await res.text()
  return {
    exists: true,
    lastModified: extractXmlTag(xml, 'getlastmodified'),
    etag: extractXmlTag(xml, 'getetag'),
    size: Number(extractXmlTag(xml, 'getcontentlength')) || undefined,
  }
}

/** 极简 XML 取值，避免为 PROPFIND 响应引入完整解析器 */
function extractXmlTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<[^>]*${tag}[^>]*>([\\s\\S]*?)</`, 'i')
  const m = xml.match(re)
  return m?.[1]?.trim()
}

/** 下载文件内容。文件不存在返回 null。 */
export async function getFile(
  config: WebDAVConfig,
  filename: string
): Promise<string | null> {
  return (await readFile(config, filename))?.content ?? null
}

/** 同时读取文件和服务器提供的 ETag。 */
export async function readFile(
  config: WebDAVConfig,
  filename: string
): Promise<{ content: string; etag: string | null } | null> {
  const url = buildUrl(config, filename)
  let res: Response
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: baseHeaders(config),
    })
  } catch (e) {
    throw translateError(e, '下载远端文件')
  }

  if (res.status === 404) return null
  if (res.status === 401) {
    throw new WebDAVError('认证失败：用户名或密码错误', 401)
  }
  if (!res.ok) {
    throw new WebDAVError(
      `下载失败：${res.status} ${res.statusText}`,
      res.status,
      res.statusText
    )
  }
  return { content: await res.text(), etag: res.headers.get('etag') }
}

/**
 * 上传文件（覆盖）。
 * 坚果云等不支持 PUT 时自动创建父目录。
 */
export async function putFile(
  config: WebDAVConfig,
  filename: string,
  content: string,
  conditions: Record<string, string> = {}
): Promise<void> {
  const url = buildUrl(config, filename)
  const upload = () => fetch(url, {
    method: 'PUT',
    headers: {
      ...baseHeaders(config),
      ...conditions,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: content,
  }).catch((e: unknown) => { throw translateError(e, '上传文件') })
  let res = await upload()
  // 409 Conflict 通常是父目录不存在
  if (res.status === 409) {
    const slash = filename.lastIndexOf('/')
    const remotePath = slash < 0 ? config.remotePath
      : `${config.remotePath.replace(/\/+$/, '')}/${filename.slice(0, slash)}`
    await ensureDir({ ...config, remotePath })
    res = await upload()
  }
  if (res.status === 401) {
    throw new WebDAVError('认证失败：用户名或密码错误', 401)
  }
  if (res.status === 412) {
    throw new WebDAVError('远端文件已被更新，请重新同步', 412)
  }
  if (!res.ok) {
    throw new WebDAVError(
      `上传失败：${res.status} ${res.statusText}`,
      res.status,
      res.statusText
    )
  }
}

/** 递归创建远端目录。已存在（405）视为成功。 */
export async function ensureDir(config: WebDAVConfig): Promise<void> {
  const base = config.serverUrl.replace(/\/+$/, '')
  const segments = config.remotePath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)

  // 逐级建目录，任一级失败就停下
  let current = base
  for (const seg of segments) {
    current = `${current}/${encodeURIComponent(seg)}`
    let res: Response
    try {
      res = await fetch(`${current}/`, {
        method: 'MKCOL',
        headers: baseHeaders(config),
      })
    } catch (e) {
      throw translateError(e, '创建远端目录')
    }
    // 201 创建成功；405 已存在；401 认证失败；其他视为失败
    if (res.status === 401) {
      throw new WebDAVError('认证失败：用户名或密码错误', 401)
    }
    if (res.status !== 201 && res.status !== 405) {
      throw new WebDAVError(
        `创建目录 ${seg} 失败：${res.status} ${res.statusText}`,
        res.status,
        res.statusText
      )
    }
  }
}

/**
 * 连通性测试。
 * 返回 { ok, message }，用于设置页的"测试连接"按钮。
 */
export async function testConnection(
  config: WebDAVConfig
): Promise<{ ok: boolean; message: string }> {
  try {
    await ensureDir(config)
    const info = await statFile(config, '.tabmark-probe')
    // 探测文件不存在是正常的，能走到这里说明认证和路径都通
    return {
      ok: true,
      message: info.exists ? '连接成功' : '连接成功，远端目录可用',
    }
  } catch (e) {
    const err = e as WebDAVError
    if (err.status === 401) {
      return { ok: false, message: '认证失败：请检查用户名和应用密码' }
    }
    return { ok: false, message: err.message }
  }
}

export { buildUrl, buildDirUrl }
