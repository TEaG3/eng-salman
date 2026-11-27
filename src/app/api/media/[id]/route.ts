import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isSameOrigin, CSRF_REJECTED } from '@/lib/auth/csrf'
import { anonKeyHash, readAnonToken } from '@/lib/auth/anon'
import { getSessionUser } from '@/lib/auth/session'
import { uploadBytesMatchMime, mayServeInline } from '@/lib/media/sniff'
import { withLogging } from '@/lib/observability'

export const runtime = 'nodejs'
export const maxDuration = 30

const MAX_CHUNK = 3 * 1024 * 1024 + 64 * 1024
const MEDIA_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
}

async function callerAttribution(req: NextRequest): Promise<{ ownerId: string | null; anonKey: string | null }> {
  const user = await getSessionUser(req)
  const token = readAnonToken(req)
  return {
    ownerId: user?.id ?? null,
    anonKey: user ? null : token ? anonKeyHash(token) : null,
  }
}

function attributionMatches(
  caller: { ownerId: string | null; anonKey: string | null },
  row: { ownerId: string | null; anonKey: string | null },
): boolean {
  if (caller.ownerId) return caller.ownerId === row.ownerId
  if (caller.anonKey) return row.anonKey !== null && caller.anonKey === row.anonKey
  return false
}

async function __canvix_patch(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  const { id } = await params
  try {
    const offset = Number(req.nextUrl.searchParams.get('offset'))
    if (!Number.isFinite(offset) || offset < 0 || offset > 2 ** 31) {
      return NextResponse.json({ error: 'Bad offset.' }, { status: 400 })
    }
    const chunk = new Uint8Array(await req.arrayBuffer())
    if (!chunk.length) return NextResponse.json({ error: 'Empty chunk.' }, { status: 400 })
    if (chunk.length > MAX_CHUNK) return NextResponse.json({ error: 'Chunk too large.' }, { status: 413 })

    const row = await db.media.findFirst({
      where: { id, finalizedAt: null },
      select: { ownerId: true, anonKey: true },
    })
    if (!row || !attributionMatches(await callerAttribution(req), row)) {
      return NextResponse.json({ error: 'Not found or already finalized.' }, { status: 404 })
    }

    // SQLite concatenation returns TEXT, so cast the concatenated value
    // back to BLOB. length(BLOB) is the byte count used by the offset guard.
    const updated = await db.$executeRaw`
      UPDATE "Media"
      SET "bytes" = CAST("bytes" || ${chunk} AS BLOB)
      WHERE "id" = ${id} AND "finalizedAt" IS NULL AND length("bytes") = ${Math.round(offset)}
    `
    if (updated === 0) {
      return NextResponse.json({ error: 'Offset mismatch — restart the upload.' }, { status: 409 })
    }
    const len = await db.$queryRaw<{ len: number }[]>`
      SELECT length("bytes") AS len FROM "Media" WHERE "id" = ${id}
    `
    return NextResponse.json({ size: Number(len[0]?.len ?? offset + chunk.length) })
  } catch (error) {
    console.error('[media/append] failed', error)
    return NextResponse.json({ error: 'Could not store the chunk.' }, { status: 500 })
  }
}

async function __canvix_put(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  const { id } = await params
  try {
    const body = (await req.json().catch(() => ({}))) as { expectedSize?: unknown }
    const expected = Number(body.expectedSize)
    if (!Number.isFinite(expected) || expected <= 0) {
      return NextResponse.json({ error: 'Bad expectedSize.' }, { status: 400 })
    }

    const row = await db.media.findFirst({
      where: { id, finalizedAt: null },
      select: { bytes: true, mime: true, ownerId: true, anonKey: true },
    })
    if (!row) return NextResponse.json({ error: 'Not found or already finalized.' }, { status: 404 })
    const bytes = new Uint8Array(row.bytes)
    if (bytes.length !== Math.round(expected)) {
      return NextResponse.json(
        { error: `Upload incomplete (${bytes.length}/${Math.round(expected)} bytes).` },
        { status: 409 },
      )
    }

    const { ownerId, anonKey } = row
    if (!attributionMatches(await callerAttribution(req), { ownerId, anonKey })) {
      return NextResponse.json({ error: 'Not found or already finalized.' }, { status: 404 })
    }
    if (!uploadBytesMatchMime(bytes, row.mime)) {
      return NextResponse.json(
        { error: 'File contents do not match the declared type — the upload was rejected.' },
        { status: 415 },
      )
    }

    const contentHash = createHash('sha256').update(bytes).digest('hex')
    const scope = ownerId ? { ownerId, anonKey: null } : { anonKey: anonKey! }
    const dupe = await db.media.findFirst({
      where: {
        contentHash,
        finalizedAt: { not: null },
        id: { not: id },
        ...scope,
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })
    if (dupe) {
      await db.media.delete({ where: { id } }).catch(() => { /* already gone */ })
      return NextResponse.json({ id: dupe.id, deduplicated: true })
    }

    await db.media.update({
      where: { id },
      data: { finalizedAt: new Date(), contentHash, keepInLibrary: true },
    })
    return NextResponse.json({ id })
  } catch (error) {
    console.error('[media/finalize] failed', error)
    return NextResponse.json({ error: 'Could not finalize the upload.' }, { status: 500 })
  }
}

async function __canvix_get(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const row = await db.media.findFirst({
      where: { id, finalizedAt: { not: null } },
      select: { bytes: true, mime: true },
    })
    if (!row) return new Response('Not found', { status: 404 })
    const buf = new Uint8Array(row.bytes)
    const storedMime = row.mime || 'application/octet-stream'
    const total = buf.length

    const inline = mayServeInline(buf, storedMime)
    const contentType = inline ? storedMime : 'application/octet-stream'
    const hardening: Record<string, string> = inline
      ? MEDIA_SECURITY_HEADERS
      : { ...MEDIA_SECURITY_HEADERS, 'Content-Disposition': 'attachment' }

    const range = req.headers.get('range')
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range)
      if (m) {
        const start = m[1] ? Number(m[1]) : 0
        const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1
        if (Number.isFinite(start) && start <= end && start < total) {
          const slice = buf.subarray(start, end + 1)
          return new Response(slice, {
            status: 206,
            headers: {
              'Content-Type': contentType,
              'Content-Length': String(slice.length),
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'public, max-age=31536000, immutable',
              ...hardening,
            },
          })
        }
      }
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
      })
    }

    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
        ...hardening,
      },
    })
  } catch (error) {
    console.error('[media/get] failed', error)
    return new Response('Media unavailable', { status: 500 })
  }
}

export const PATCH = withLogging('PATCH /api/media/[id]', __canvix_patch)
export const PUT = withLogging('PUT /api/media/[id]', __canvix_put)
export const GET = withLogging('GET /api/media/[id]', __canvix_get)
