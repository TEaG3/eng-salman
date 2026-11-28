/**
 * Application-layer encryption for provider and stock API credentials.
 * AES-256-GCM via Web Crypto works in Node and Cloudflare Workers.
 * Stored values use a versioned prefix so later key rotation is possible.
 *
 * Configure AI_CREDENTIALS_ENCRYPTION_KEY as 64 hex characters (32 bytes)
 * or base64 encoding of exactly 32 random bytes. Never commit this secret.
 */
const PREFIX = 'enc:v1:'
const AAD = new TextEncoder().encode('MIDAD:credential:v1')

export interface OpenCredentialResult {
  value: string
  /** Present when a legacy plaintext value was transparently re-encrypted. */
  upgradedValue?: string
}

function cryptoApi(): Crypto {
  const api = globalThis.crypto
  if (!api?.subtle) throw new Error('Web Crypto is unavailable in this runtime.')
  return api
}

function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function readMasterKey(): Uint8Array {
  const configured = process.env.AI_CREDENTIALS_ENCRYPTION_KEY?.trim()
  if (!configured) {
    throw new Error('AI_CREDENTIALS_ENCRYPTION_KEY is not configured. Add a 32-byte secret before saving AI credentials.')
  }

  let bytes: Uint8Array
  if (/^[0-9a-f]{64}$/i.test(configured)) {
    bytes = new Uint8Array(32)
    for (let i = 0; i < 32; i++) bytes[i] = Number.parseInt(configured.slice(i * 2, i * 2 + 2), 16)
  } else {
    try {
      bytes = decodeBase64(configured)
    } catch {
      throw new Error('AI_CREDENTIALS_ENCRYPTION_KEY must be 64 hex characters or base64 for 32 bytes.')
    }
  }
  if (bytes.byteLength !== 32) {
    throw new Error('AI_CREDENTIALS_ENCRYPTION_KEY must decode to exactly 32 bytes.')
  }
  return bytes
}

async function importMasterKey(): Promise<CryptoKey> {
  return cryptoApi().subtle.importKey('raw', toArrayBuffer(readMasterKey()), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export function isEncryptedCredential(value: string): boolean {
  return value.startsWith(PREFIX)
}

/** Encrypt a new API credential. Missing master key is a hard failure. */
export async function encryptCredential(value: string): Promise<string> {
  if (!value) throw new Error('Cannot encrypt an empty credential.')
  if (isEncryptedCredential(value)) return value
  const iv = cryptoApi().getRandomValues(new Uint8Array(12))
  const key = await importMasterKey()
  const encrypted = await cryptoApi().subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(AAD), tagLength: 128 },
    key,
    toArrayBuffer(new TextEncoder().encode(value)),
  )
  const ciphertext = new Uint8Array(encrypted)
  const combined = new Uint8Array(iv.byteLength + ciphertext.byteLength)
  combined.set(iv, 0)
  combined.set(ciphertext, iv.byteLength)
  return PREFIX + encodeBase64Url(combined)
}

/**
 * Decrypt stored credentials. Legacy plaintext values remain readable if no
 * master key has been configured yet, preserving existing installations.
 * When a key is present, legacy values are upgraded and callers should persist
 * upgradedValue immediately. Encrypted values fail closed without the key.
 */
export async function openCredential(stored: string): Promise<OpenCredentialResult> {
  if (!isEncryptedCredential(stored)) {
    if (!stored) return { value: '' }
    if (!process.env.AI_CREDENTIALS_ENCRYPTION_KEY?.trim()) return { value: stored }
    return { value: stored, upgradedValue: await encryptCredential(stored) }
  }

  const payload = decodeBase64(stored.slice(PREFIX.length))
  if (payload.byteLength < 12 + 16) throw new Error('Stored AI credential is malformed.')
  const iv = payload.subarray(0, 12)
  const ciphertext = payload.subarray(12)
  const key = await importMasterKey()
  const plaintext = await cryptoApi().subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(AAD), tagLength: 128 },
    key,
    toArrayBuffer(ciphertext),
  )
  return { value: new TextDecoder().decode(plaintext) }
}

/** Never show ciphertext fragments as a masked key in the UI. */
export function maskStoredCredential(stored: string, maskLegacy: (value: string) => string): string {
  return isEncryptedCredential(stored) ? '••••••••' : maskLegacy(stored)
}
