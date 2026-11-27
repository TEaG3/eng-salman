import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/auth/session'
import { anonKeyHash, readAnonToken } from '@/lib/auth/anon'
import { withLogging } from '@/lib/observability'

export const runtime = 'nodejs'

const QUOTA_MB = Math.max(8, Number(process.env.CANVIX_UPLOAD_QUOTA_MB ?? 256))
const LIST_LIMIT = 100

async function __canvix_get(req: NextRequest) {
  try {
    const user = await getSessionUser(req)
    const token = readAnonToken(req)
    const ownerId = user?.id ?? null
    const anonKey = user ? null : token ? anonKeyHash(token) : null

    if (!ownerId && !anonKey) {
      return NextResponse.json({ items: [], usedBytes: 0, quotaBytes: QUOTA_MB * 1024 * 1024 })
    }

    const scope = ownerId ? { ownerId } : { anonKey: anonKey! }
    const where = {
      keepInLibrary: true,
      finalizedAt: { not: null },
      ...scope,
    }
    const [items, used] = await Promise.all([
      db.media.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: LIST_LIMIT,
        select: { id: true, mime: true, name: true, size: true, createdAt: true },
      }),
      db.media.aggregate({ where, _sum: { size: true } }),
    ])

    return NextResponse.json({
      items,
      usedBytes: used._sum.size ?? 0,
      quotaBytes: QUOTA_MB * 1024 * 1024,
    })
  } catch (error) {
    console.error('[media/library] failed', error)
    return NextResponse.json({ error: 'Could not load the uploads library.' }, { status: 500 })
  }
}

export const GET = withLogging('GET /api/media/library', __canvix_get)
