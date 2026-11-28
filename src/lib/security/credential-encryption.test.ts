import { afterEach, describe, expect, it, vi } from 'vitest'
import { encryptCredential, isEncryptedCredential, maskStoredCredential, openCredential } from './credential-encryption'

const KEY = Array.from({ length: 32 }, (_, i) => String(i % 10)).join('')

afterEach(() => vi.unstubAllEnvs())

describe('credential encryption (AES-256-GCM)', () => {
  it('encrypts and decrypts with the configured 32-byte key', async () => {
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', KEY)
    const encrypted = await encryptCredential('sk-example-secret')
    expect(isEncryptedCredential(encrypted)).toBe(true)
    expect(encrypted).not.toContain('sk-example-secret')
    await expect(openCredential(encrypted)).resolves.toEqual({ value: 'sk-example-secret' })
  })

  it('uses a fresh IV for every encryption', async () => {
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', KEY)
    const a = await encryptCredential('same secret')
    const b = await encryptCredential('same secret')
    expect(a).not.toBe(b)
    await expect(openCredential(a)).resolves.toEqual({ value: 'same secret' })
    await expect(openCredential(b)).resolves.toEqual({ value: 'same secret' })
  })

  it('upgrades legacy plaintext when a key is available', async () => {
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', KEY)
    const opened = await openCredential('legacy-secret')
    expect(opened.value).toBe('legacy-secret')
    expect(opened.upgradedValue).toBeDefined()
    expect(isEncryptedCredential(opened.upgradedValue!)).toBe(true)
  })

  it('keeps legacy installations readable until a master key is configured', async () => {
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', '')
    await expect(openCredential('legacy-secret')).resolves.toEqual({ value: 'legacy-secret' })
    await expect(encryptCredential('new-secret')).rejects.toThrow(/AI_CREDENTIALS_ENCRYPTION_KEY/)
  })

  it('fails closed for ciphertext when the master key is absent or wrong', async () => {
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', KEY)
    const encrypted = await encryptCredential('secret')
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', '')
    await expect(openCredential(encrypted)).rejects.toThrow(/AI_CREDENTIALS_ENCRYPTION_KEY/)
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', 'ff'.repeat(32))
    await expect(openCredential(encrypted)).rejects.toThrow()
  })

  it('masks ciphertext without revealing encoded fragments', () => {
    expect(maskStoredCredential('enc:v1:abc123secret', () => 'legacy-mask')).toBe('••••••••')
    expect(maskStoredCredential('legacy-key', () => 'legacy-mask')).toBe('legacy-mask')
  })

  it('rejects malformed master keys', async () => {
    vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', 'AAAA')
    await expect(encryptCredential('secret')).rejects.toThrow(/exactly 32 bytes/)
  })
})
