const FORMAT = 'H2TAB-ENCRYPTED-1'
const ITERATIONS = 600_000
const encoder = new TextEncoder()

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(value: string) {
  try {
    return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
  } catch {
    throw new Error('加密备份文件损坏')
  }
}

export function isEncryptedBackup(content: string): boolean {
  return content.startsWith(FORMAT + ':')
}

function parseEnvelope(content: string) {
  const [format, encodedSalt, encodedIv, encodedPayload, extra] = content.split(':')
  if (format !== FORMAT || !encodedSalt || !encodedIv || !encodedPayload || extra !== undefined) {
    throw new Error('加密备份格式无效或版本不受支持')
  }
  const salt = fromBase64(encodedSalt)
  const iv = fromBase64(encodedIv)
  const payload = fromBase64(encodedPayload)
  if (salt.length !== 16 || iv.length !== 12 || payload.length < 16) {
    throw new Error('加密备份文件损坏')
  }
  return { salt, iv, payload }
}

/** 每次同步派生一次密钥，每个文件独立生成 AES-GCM nonce。 */
export async function openBackupEncryption(passphrase: string, snapshot: string | undefined) {
  const salt = snapshot === undefined
    ? crypto.getRandomValues(new Uint8Array(16))
    : parseEnvelope(snapshot).salt
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
  const encodedSalt = toBase64(salt)
  return {
    // 按盐区分独立建立的备份，避免首次并发写入时的壁纸重名。
    assetNamespace: encodedSalt.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    async seal(content: string, purpose: string): Promise<string> {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(FORMAT + ':' + purpose) },
        key,
        encoder.encode(content)
      )
      return [FORMAT, encodedSalt, toBase64(iv), toBase64(new Uint8Array(encrypted))].join(':')
    },
    async unseal(content: string, purpose: string): Promise<string> {
      const { salt: fileSalt, iv, payload } = parseEnvelope(content)
      if (toBase64(fileSalt) !== encodedSalt) throw new Error('文件不属于当前加密备份')
      try {
        const decrypted = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv, additionalData: encoder.encode(FORMAT + ':' + purpose) },
          key,
          payload
        )
        return new TextDecoder('utf-8', { fatal: true }).decode(decrypted)
      } catch {
        throw new Error('无法解密备份，请检查同步加密口令，或确认文件未损坏')
      }
    },
  }
}

export type BackupEncryption = Awaited<ReturnType<typeof openBackupEncryption>>
