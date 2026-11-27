import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isSameOrigin, CSRF_REJECTED } from '@/lib/auth/csrf'
import { getSessionUser } from '@/lib/auth/session'
import { anonKeyHash, readAnonToken } from '@/lib/auth/anon'
import { withLogging } from '@/lib/observability'

export const runtime = 'nodejs'

function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.replace(/[\\\\/]|\\.\\./g, '').trim().slice(0, 200)
  return trimmed || null
}

async function __canvix_patch(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  const { id } = await params
  try {
    const body = (await req.json().catch(() => ({}))) as { name?: unknown }
    const name = sanitizeName(body.name)
    if (!name) return NextResponse.json({ error: 'A name is required.' }, { status: 400 })

    const user = await getSessionUser(req)
    const token = readAnonToken(req)
    const ownerId = user?.id ?? null
    const anonKey = user ? null : token ? anonKeyHash(token) : null
    if (!ownerId && !anonKey) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

    const scope = ownerId ? { ownerId } : { anonKey: anonKey! }
    const updated = await db.media.updateMany({
      where: { id, keepInLibrary: true, ...scope },
      data: { name },
    })
    if (updated.count === 0) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    return NextResponse.json({ ok: true, name })
  } catch (error) {
    console.error('[media/library rename] failed', error)
    return NextResponse.json({ error: 'Could not rename.' }, { status: 500 })
  }
}

async function __canvix_delete(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  const { id } = await params
  try {
    const user = await getSessionUser(req)
    const token = readAnonToken(req)
    const ownerId = user?.id ?? null
    const anonKey = user ? null : token ? anonKeyHash(token) : null
    if (!ownerId && !anonKey) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

    const scope = ownerId ? { ownerId } : { anonKey: anonKey! }
    const updated = await db.media.updateMany({
      where: { id, keepInLibrary: true, ...scope },
      data: { keepInLibrary: false },
    })
    if (updated.count === 0) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[media/library delete] failed', error)
    return NextResponse.json({ error: 'Could not remove.' }, { status: 500 })
  }
}

export const PATCH = withLogging('PATCH /api/media/library/[id]', __canvix_patch)
export const DELETE = withLogging('DELETE /api/media/library/[id]', __canvix_delete)
