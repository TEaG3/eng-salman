// Unit tests for the v0.14 (D1) uploads-library routes.
//
// Invariants:
//   1. GET lists only the caller's attribution and never selects bytes
//   2. PATCH/DELETE are attribution-scoped (foreign ids are flat 404s)
//   3. DELETE clears keepInLibrary instead of deleting referenced media
//   4. an attribution-less caller gets an honest empty library

import { describe, it, expect, vi, beforeEach } from 'vitest'

const mediaFindMany = vi.hoisted(() => vi.fn())
const mediaAggregate = vi.hoisted(() => vi.fn())
const mediaUpdateMany = vi.hoisted(() => vi.fn())
const dbMock = vi.hoisted(() => ({
  media: {
    findMany: mediaFindMany,
    aggregate: mediaAggregate,
    updateMany: mediaUpdateMany,
  },
}))
vi.mock('@/lib/db', () => ({ db: dbMock }))

const getSessionUser = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/session', () => ({ getSessionUser }))

const readAnonToken = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/anon', () => ({
  readAnonToken,
  anonKeyHash: (t: string) => `hash(${t})`,
}))

vi.mock('@/lib/observability', () => ({
  withLogging: (_name: string, fn: unknown) => fn,
}))

import { NextRequest } from 'next/server'
import { GET } from './route'
import { PATCH, DELETE } from './[id]/route'

const USER_A = { id: 'user-a', username: 'alpha', createdAt: new Date() }
const USER_B = { id: 'user-b', username: 'beta', createdAt: new Date() }

function getReq(opts: { user?: unknown; anon?: string | null } = {}) {
  getSessionUser.mockResolvedValue(opts.user ?? null)
  readAnonToken.mockReturnValue(opts.anon === undefined ? null : opts.anon)
  return new NextRequest('http://localhost/api/media/library')
}

function idReq(id: string, opts: { user?: unknown; anon?: string | null; body?: unknown; method?: string } = {}) {
  getSessionUser.mockResolvedValue(opts.user ?? null)
  readAnonToken.mockReturnValue(opts.anon === undefined ? null : opts.anon)
  return new NextRequest(`http://localhost/api/media/library/${id}`, {
    method: opts.method ?? 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts.body ?? {}),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mediaFindMany.mockResolvedValue([])
  mediaAggregate.mockResolvedValue({ _sum: { size: 0 } })
  mediaUpdateMany.mockResolvedValue({ count: 1 })
})

describe('GET /api/media/library', () => {
  it('returns the owner-scoped rows with quota', async () => {
    mediaFindMany.mockResolvedValueOnce([
      { id: 'm1', mime: 'image/png', name: 'logo.png', size: 1000, createdAt: new Date('2026-11-01T00:00:00Z') },
    ])
    mediaAggregate.mockResolvedValueOnce({ _sum: { size: 1000 } })
    const res = await GET(getReq({ user: USER_A }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toEqual([
      { id: 'm1', mime: 'image/png', name: 'logo.png', size: 1000, createdAt: '2026-11-01T00:00:00.000Z' },
    ])
    expect(body.usedBytes).toBe(1000)
    expect(body.quotaBytes).toBe(256 * 1024 * 1024)
    expect(mediaFindMany.mock.calls[0][0].where).toEqual({
      keepInLibrary: true,
      finalizedAt: { not: null },
      ownerId: 'user-a',
    })
    expect(mediaAggregate.mock.calls[0][0].where).toEqual(mediaFindMany.mock.calls[0][0].where)
  })

  it('scopes anonymous callers by their anonKey', async () => {
    mediaFindMany.mockResolvedValueOnce([])
    mediaAggregate.mockResolvedValueOnce({ _sum: { size: 0 } })
    const res = await GET(getReq({ anon: 'tok-123' }))
    expect(res.status).toBe(200)
    expect(mediaFindMany.mock.calls[0][0].where).toEqual({
      keepInLibrary: true,
      finalizedAt: { not: null },
      anonKey: 'hash(tok-123)',
    })
  })

  it('attribution-less caller gets an honest empty library without querying', async () => {
    const res = await GET(getReq({}))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toEqual([])
    expect(body.usedBytes).toBe(0)
    expect(mediaFindMany).not.toHaveBeenCalled()
    expect(mediaAggregate).not.toHaveBeenCalled()
  })

  it('never selects the bytes column', async () => {
    await GET(getReq({ user: USER_A }))
    expect(mediaFindMany.mock.calls[0][0].select).not.toHaveProperty('bytes')
  })
})

describe('PATCH /api/media/library/[id] (rename)', () => {
  it('renames within the attribution', async () => {
    mediaUpdateMany.mockResolvedValueOnce({ count: 1 })
    const res = await PATCH(idReq('m1', { user: USER_A, body: { name: 'hero.png' } }), {
      params: Promise.resolve({ id: 'm1' }),
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, name: 'hero.png' })
    expect(mediaUpdateMany.mock.calls[0][0]).toEqual({
      where: { id: 'm1', keepInLibrary: true, ownerId: 'user-a' },
      data: { name: 'hero.png' },
    })
  })

  it('foreign id is a flat 404', async () => {
    mediaUpdateMany.mockResolvedValueOnce({ count: 0 })
    const res = await PATCH(idReq('m-foreign', { user: USER_A, body: { name: 'x' } }), {
      params: Promise.resolve({ id: 'm-foreign' }),
    })
    expect(res.status).toBe(404)
  })

  it('sanitizes the name: path fragments and traversal stripped', async () => {
    mediaUpdateMany.mockResolvedValueOnce({ count: 1 })
    const res = await PATCH(
      idReq('m1', { user: USER_A, body: { name: '../../etc/passwd' } }),
      { params: Promise.resolve({ id: 'm1' }) },
    )
    expect(res.status).toBe(200)
    expect((await res.json()).name).toBe('etcpasswd')
  })

  it('empty name is a 400', async () => {
    const res = await PATCH(idReq('m1', { user: USER_A, body: { name: '   ' } }), {
      params: Promise.resolve({ id: 'm1' }),
    })
    expect(res.status).toBe(400)
    expect(mediaUpdateMany).not.toHaveBeenCalled()
  })

  it('cross-origin PATCH is rejected by the CSRF guard', async () => {
    getSessionUser.mockResolvedValue(USER_A)
    readAnonToken.mockReturnValue(null)
    const req = new NextRequest('http://localhost/api/media/library/m1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
      body: JSON.stringify({ name: 'x' }),
    })
    const res = await PATCH(req, { params: Promise.resolve({ id: 'm1' }) })
    expect(res.status).toBe(403)
    expect(mediaUpdateMany).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/media/library/[id]', () => {
  it('clears keepInLibrary (row survives for referenced designs)', async () => {
    mediaUpdateMany.mockResolvedValueOnce({ count: 1 })
    const res = await DELETE(idReq('m1', { user: USER_A, method: 'DELETE' }), {
      params: Promise.resolve({ id: 'm1' }),
    })
    expect(res.status).toBe(200)
    expect(mediaUpdateMany.mock.calls[0][0]).toEqual({
      where: { id: 'm1', keepInLibrary: true, ownerId: 'user-a' },
      data: { keepInLibrary: false },
    })
  })

  it('foreign id is a flat 404', async () => {
    mediaUpdateMany.mockResolvedValueOnce({ count: 0 })
    const res = await DELETE(idReq('m-foreign', { user: USER_B, method: 'DELETE' }), {
      params: Promise.resolve({ id: 'm-foreign' }),
    })
    expect(res.status).toBe(404)
  })
})
