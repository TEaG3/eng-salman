import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/session'
import { isSameOrigin, CSRF_REJECTED } from '@/lib/auth/csrf'
import { rateLimit, getClientForSlotForUser } from '@/lib/ai/provider'
import { TEMPLATES } from '@/lib/templates'
import { rankTemplates, type TemplateRecommendation } from '@/lib/templates/recommend'
import { withLogging } from '@/lib/observability'

export const runtime = 'nodejs'
export const maxDuration = 30
export const dynamic = 'force-dynamic'

interface RankedModelItem {
  slug?: unknown
  reason?: unknown
}

/** Parse a model rerank, but accept only slugs already in the local candidate set. */
function parseModelRanking(raw: string, candidates: TemplateRecommendation[]): TemplateRecommendation[] | null {
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown
    if (!Array.isArray(parsed)) return null
    const bySlug = new Map(candidates.map((candidate) => [candidate.slug, candidate]))
    const seen = new Set<string>()
    const ranked: TemplateRecommendation[] = []
    for (const item of parsed as RankedModelItem[]) {
      if (!item || typeof item.slug !== 'string' || seen.has(item.slug)) continue
      const candidate = bySlug.get(item.slug)
      if (!candidate) continue
      seen.add(item.slug)
      ranked.push({
        ...candidate,
        reasons: typeof item.reason === 'string' && item.reason.trim()
          ? [item.reason.trim().slice(0, 180), ...candidate.reasons.slice(0, 2)]
          : candidate.reasons,
      })
    }
    return ranked.length ? ranked : null
  } catch {
    return null
  }
}

async function __post(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  const limit = rateLimit('templates:recommend', req, 10, 60)
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'وصلت إلى حد الاقتراحات المؤقت. حاول بعد قليل.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    )
  }

  const body = await req.json().catch(() => ({})) as { description?: unknown }
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1200) : ''
  if (description.length < 3) {
    return NextResponse.json({ error: 'اكتب وصفاً مختصراً لمشروعك حتى نرشح القالب المناسب.' }, { status: 400 })
  }

  const candidates = rankTemplates(description, TEMPLATES, 10)
  if (!candidates.length) {
    return NextResponse.json({ recommendations: [], method: 'local-match' })
  }

  // Local scoring is always available. A configured text model may reorder
  // these candidates, but it cannot invent a template or change its metadata.
  let provider: Awaited<ReturnType<typeof getClientForSlotForUser>> = null
  try {
    const user = await getSessionUser(req)
    provider = await getClientForSlotForUser('text', user?.id ?? null)
  } catch {
    provider = null
  }
  if (provider) {
    try {
      const completion = await provider.zai.chat.completions.create({
        model: provider.model ?? 'glm-4.7',
        messages: [
          {
            role: 'system',
            content: 'أنت خبير اختيار قوالب تصميم. أعد ترتيب المرشحين فقط حسب ملاءمتهم لوصف المشروع. لا تخترع قوالب ولا تغيّر slugs. أخرج JSON array فقط: [{"slug":"candidate-slug","reason":"سبب عربي قصير"}]. اذكر كل مرشح مرة واحدة.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              description,
              candidates: candidates.map(({ slug, name, category, width, height, reasons }) => ({
                slug, name, category, width, height, reasons,
              })),
            }),
          },
        ],
        max_tokens: 900,
      })
      const raw = completion.choices?.[0]?.message?.content
      if (typeof raw === 'string') {
        const reranked = parseModelRanking(raw, candidates)
        if (reranked) return NextResponse.json({ recommendations: reranked.slice(0, 6), method: 'model-rerank' })
      }
    } catch {
      // A model quota/provider failure falls back to local scoring.
    }
  }

  return NextResponse.json({ recommendations: candidates.slice(0, 6), method: 'local-match' })
}

export const POST = withLogging('POST /api/templates/recommend', __post)
