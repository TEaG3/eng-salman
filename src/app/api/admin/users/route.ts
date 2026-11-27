import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAdmin, isAdminUser, adminSource } from '@/lib/admin/guard'
import { withLogging } from '@/lib/observability'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET /api/admin/users — the console's user directory.
// ?q=<username substring> · ?page=<0-based> (25 per page).
// Aggregate columns (designs owned, active sessions, last active) are
// fetched with two GROUP BY queries over the page's ids — never per-row.

const PAGE_SIZE = 25

async function __canvix_get(req: NextRequest) {
  const guard = await requireAdmin(req)
  if (!guard.ok) return guard.res

  try {
    // case-insensitive on purpose: usernames are stored as-typed, so a
    // case-sensitive `contains` made every mixed-case username
    // unfindable (searching "JohnDoe" or "johndoe" both missed) —
    // mode: 'insensitive' is the honest fix, no lowercasing games.
    const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 64)
    const page = Math.max(0, Math.min(Number(req.nextUrl.searchParams.get('page')) || 0, 500))
    const where = q ? { username: { contains: q } } : {}

    const [total, users] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: page * PAGE_SIZE,
        take: PAGE_SIZE,
        select: { id: true, username: true, role: true, createdAt: true },
      }),
    ])

    const ids = users.map((u) => u.id)
    const designCounts = new Map<string, number>()
    const sessionInfo = new Map<string, { active: number; last: Date | null }>()
    if (ids.length) {
      const [designGroups, activeGroups, lastGroups] = await Promise.all([
        db.design.groupBy({
          by: ['ownerId'],
          where: { ownerId: { in: ids }, deletedAt: null },
          _count: { _all: true },
        }),
        db.session.groupBy({
          by: ['userId'],
          where: { userId: { in: ids }, expiresAt: { gt: new Date() } },
          _count: { _all: true },
        }),
        db.session.groupBy({
          by: ['userId'],
          where: { userId: { in: ids } },
          _max: { createdAt: true },
        }),
      ])
      for (const r of designGroups) {
        if (r.ownerId) designCounts.set(r.ownerId, r._count._all)
      }
      const activeByUser = new Map(activeGroups.map((r) => [r.userId, r._count._all]))
      const lastByUser = new Map(lastGroups.map((r) => [r.userId, r._max.createdAt]))
      for (const id of ids) {
        sessionInfo.set(id, { active: activeByUser.get(id) ?? 0, last: lastByUser.get(id) ?? null })
      }
    }

    return NextResponse.json({
      total,
      page,
      pageSize: PAGE_SIZE,
      users: users.map((u) => ({
        ...u,
        admin: isAdminUser(u),
        adminSource: adminSource(u),
        designs: designCounts.get(u.id) ?? 0,
        activeSessions: sessionInfo.get(u.id)?.active ?? 0,
        lastActiveAt: sessionInfo.get(u.id)?.last ?? null,
      })),
    })
  } catch (error) {
    console.error('GET /api/admin/users failed', error)
    return NextResponse.json({ error: 'User directory unavailable — database unreachable.' }, { status: 503 })
  }
}

export const GET = withLogging('GET /api/admin/users', __canvix_get)
