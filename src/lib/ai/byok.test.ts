// Unit tests for the BYOK module (v0.23): validators, slot picking,
// masked listing — all against a mocked db, same pattern as
// admin/config.test.ts.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const findMany = vi.hoisted(() => vi.fn())
const count = vi.hoisted(() => vi.fn())
const create = vi.hoisted(() => vi.fn())
const findFirst = vi.hoisted(() => vi.fn())
const update = vi.hoisted(() => vi.fn())
const del = vi.hoisted(() => vi.fn())
const dbMock = vi.hoisted(() => ({
  userAIProvider: { findMany, count, create, findFirst, update, delete: del },
}))
vi.mock('@/lib/db', () => ({ db: dbMock }))

import { parseSlots, validateUserProvider, pickUserSlot, saveUserProvider, listUserProviders, resolveUserSlot } from './byok'
import { isEncryptedCredential, openCredential } from '@/lib/security/credential-encryption'

afterEach(() => vi.unstubAllEnvs())

beforeEach(() => {
  vi.stubEnv('AI_CREDENTIALS_ENCRYPTION_KEY', Array.from({ length: 32 }, (_, i) => String(i % 10)).join(''))
  vi.clearAllMocks()
})

describe('parseSlots', () => {
  it('parses a comma list and drops unknowns', () => {
    expect(parseSlots('text,vision')).toEqual(['text', 'vision'])
    expect(parseSlots('text, bogus ,video')).toEqual(['text', 'video'])
  })
  it('tolerates empty/absent input', () => {
    expect(parseSlots(undefined)).toEqual([])
    expect(parseSlots('')).toEqual([])
    expect(parseSlots(null)).toEqual([])
  })
})

describe('validateUserProvider (v0.23)', () => {
  it('accepts a clean provider', () => {
    const out = validateUserProvider({ label: 'My key', baseUrl: 'https://api.example.com/v1', apiKey: 'sk-123', slots: ['text'] })
    expect(out.ok).toBe(true)
    if (out.ok) {
      expect(out.value.label).toBe('My key')
      expect(out.value.slots).toEqual(['text'])
    }
  })
  it('normalizes the URL like the admin table', () => {
    const out = validateUserProvider({ label: 'My key', baseUrl: 'https://api.example.com/v1/', apiKey: 'sk-123', slots: 'text' })
    expect(out.ok).toBe(true)
  })
  it('rejects short/long labels', () => {
    expect(validateUserProvider({ label: 'ab', baseUrl: 'https://x.example/v1', apiKey: 'sk-1', slots: ['text'] }).ok).toBe(false)
    expect(
      validateUserProvider({ label: 'x'.repeat(61), baseUrl: 'https://x.example/v1', apiKey: 'sk-1', slots: ['text'] }).ok
    ).toBe(false)
  })
  it('rejects non-http(s) and credential-embedding URLs (admin rules reuse)', () => {
    expect(validateUserProvider({ label: 'My key', baseUrl: 'ftp://x/v1', apiKey: 'sk-1', slots: ['text'] }).ok).toBe(false)
    expect(validateUserProvider({ label: 'My key', baseUrl: 'https://user:pass@x/v1', apiKey: 'sk-1', slots: ['text'] }).ok).toBe(false)
  })
  it('requires at least one known slot', () => {
    const out = validateUserProvider({ label: 'My key', baseUrl: 'https://x.example/v1', apiKey: 'sk-1', slots: [] })
    expect(out.ok).toBe(false)
  })
  it('validates per-slot model ids, drops unknown keys', () => {
    const out = validateUserProvider({
      label: 'My key',
      baseUrl: 'https://x.example/v1',
      apiKey: 'sk-1',
      slots: ['text', 'vision'],
      models: { text: 'glm-4.7', vision: 'bad model!', bogus: 'x' },
    })
    expect(out.ok).toBe(false) // 'bad model!' fails MODEL_RE (space + !)
    const out2 = validateUserProvider({
      label: 'My key',
      baseUrl: 'https://x.example/v1',
      apiKey: 'sk-1',
      slots: ['text', 'vision'],
      models: { text: 'glm-4.7', bogus: 'dropped' },
    })
    expect(out2.ok).toBe(true)
    if (out2.ok) expect(out2.value.models).toEqual({ text: 'glm-4.7' })
  })
})

describe('pickUserSlot (BYOK precedence per slot)', () => {
  const row = (over: Partial<Parameters<typeof pickUserSlot>[1][number]> = {}) => ({
    id: 'p1',
    label: 'First',
    baseUrl: 'https://one.example/v1',
    apiKey: 'sk-one',
    slots: 'text,vision',
    models: { text: 'glm-4.7' },
    ...over,
  })

  it('answers the first provider covering the slot, in insertion order', () => {
    const rows = [row(), row({ id: 'p2', label: 'Second', slots: 'text' })]
    const picked = pickUserSlot('text', rows)
    expect(picked?.providerId).toBe('p1')
    expect(picked?.source).toBe('user')
    expect(picked?.model).toBe('glm-4.7')
  })
  it('skips providers that do not cover the slot', () => {
    const rows = [row({ slots: 'vision' }), row({ id: 'p2', label: 'Second', baseUrl: 'https://two.example/v1', apiKey: 'sk-two', slots: 'text' })]
    const picked = pickUserSlot('text', rows)
    expect(picked?.providerId).toBe('p2')
    expect(picked?.apiKey).toBe('sk-two')
  })
  it('returns null when nothing covers the slot (fallback to instance chain)', () => {
    expect(pickUserSlot('video', [row()])).toBeNull()
    expect(pickUserSlot('text', [])).toBeNull()
  })
  it('carries no model when the slot has none configured', () => {
    const picked = pickUserSlot('vision', [row()])
    expect(picked?.model).toBeUndefined()
  })
})

describe('BYOK encrypted persistence', () => {
  const date = new Date('2026-11-28T12:00:00.000Z')

  it('encrypts credentials before saving a user provider', async () => {
    count.mockResolvedValue(0)
    create.mockImplementation(async ({ data }) => ({
      ...data, id: 'provider-1', createdAt: date, updatedAt: date,
    }))
    const result = await saveUserProvider('user-1', {
      label: 'My provider',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-private-value',
      slots: ['text'],
      models: { text: 'model-a' },
    })
    expect(result.ok).toBe(true)
    const stored = create.mock.calls[0][0].data.apiKey as string
    expect(isEncryptedCredential(stored)).toBe(true)
    expect(stored).not.toContain('sk-private-value')
    await expect(openCredential(stored)).resolves.toMatchObject({ value: 'sk-private-value' })
    if (result.ok) expect(result.value.keyMask).toBe('••••••••')
  })

  it('masks encrypted credentials in provider listings', async () => {
    const apiKey = await (await import('@/lib/security/credential-encryption')).encryptCredential('sk-list-secret')
    findMany.mockResolvedValue([{
      id: 'provider-2', userId: 'user-1', label: 'List provider',
      baseUrl: 'https://api.example.com/v1', apiKey, slots: 'text',
      models: { text: 'model-a' }, createdAt: date, updatedAt: date,
    }])
    const listed = await listUserProviders('user-1')
    expect(listed[0].keyMask).toBe('••••••••')
    expect(JSON.stringify(listed)).not.toContain('sk-list-secret')
  })

  it('decrypts credentials only for the server-side slot resolver', async () => {
    const apiKey = await (await import('@/lib/security/credential-encryption')).encryptCredential('sk-resolved-secret')
    findMany.mockResolvedValue([{
      id: 'provider-3', label: 'Resolver', baseUrl: 'https://api.example.com/v1',
      apiKey, slots: 'text', models: { text: 'model-a' },
    }])
    const resolved = await resolveUserSlot('text', 'user-1')
    expect(resolved?.apiKey).toBe('sk-resolved-secret')
    expect(resolved?.model).toBe('model-a')
    expect(update).not.toHaveBeenCalled()
  })
})
