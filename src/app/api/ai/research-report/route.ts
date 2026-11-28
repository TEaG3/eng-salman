import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/session'
import { isSameOrigin, CSRF_REJECTED } from '@/lib/auth/csrf'
import { getClientForSlotForUser, rateLimit } from '@/lib/ai/provider'
import { withLogging } from '@/lib/observability'

export const runtime = 'nodejs'
export const maxDuration = 60
export const dynamic = 'force-dynamic'

interface TavilyResult {
  title?: unknown
  url?: unknown
  content?: unknown
  score?: unknown
  published_date?: unknown
}

interface ReportSource {
  index: number
  title: string
  url: string
  domain: string
  excerpt: string
  publishedDate?: string
}

function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.toString()
  } catch {
    return null
  }
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function normalizeSources(value: unknown): ReportSource[] {
  if (!Array.isArray(value)) return []
  const sources: ReportSource[] = []
  const seen = new Set<string>()
  for (const item of value as TavilyResult[]) {
    const url = safeSourceUrl(item?.url)
    if (!url || seen.has(url)) continue
    const title = cleanText(item.title, 180) || domainOf(url)
    const excerpt = cleanText(item.content, 1100)
    if (!excerpt) continue
    seen.add(url)
    sources.push({
      index: sources.length + 1,
      title,
      url,
      domain: domainOf(url),
      excerpt,
      ...(typeof item.published_date === 'string' ? { publishedDate: item.published_date.slice(0, 40) } : {}),
    })
    if (sources.length >= 6) break
  }
  return sources
}

async function __post(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  const limit = rateLimit('ai:research-report', req, 4, 300)
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'تم تجاوز حد إنشاء التقارير مؤقتاً. حاول بعد قليل.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    )
  }

  const body = await req.json().catch(() => ({})) as { query?: unknown }
  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 400) : ''
  if (query.length < 5) {
    return NextResponse.json({ error: 'اكتب موضوعاً واضحاً للتقرير (5 أحرف على الأقل).' }, { status: 400 })
  }

  const searchKey = process.env.TAVILY_API_KEY?.trim()
  if (!searchKey) {
    return NextResponse.json(
      {
        code: 'SEARCH_NOT_CONFIGURED',
        error: 'البحث الخارجي غير مفعّل بعد. أضف TAVILY_API_KEY إلى أسرار Cloudflare لهذا الـ Worker.',
      },
      { status: 503 },
    )
  }

  let userId: string | null = null
  try {
    userId = (await getSessionUser(req))?.id ?? null
  } catch {
    userId = null
  }
  let provider
  try {
    provider = await getClientForSlotForUser('text', userId)
  } catch {
    provider = null
  }
  if (!provider) {
    return NextResponse.json(
      { code: 'TEXT_PROVIDER_NOT_CONFIGURED', error: 'لا يوجد نموذج نصي متصل. أضف مزوّداً لخانة الكتابة من إعدادات الذكاء الاصطناعي أو ملفك الشخصي.' },
      { status: 503 },
    )
  }

  try {
    const searchResponse = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + searchKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        search_depth: 'basic',
        topic: 'general',
        max_results: 6,
        include_answer: false,
        include_raw_content: false,
        safe_search: true,
      }),
    })
    if (!searchResponse.ok) {
      return NextResponse.json(
        { code: 'SEARCH_FAILED', error: 'تعذر الحصول على نتائج البحث. تحقق من رصيد خدمة البحث ومفتاحها.' },
        { status: 502 },
      )
    }

    const searchData = await searchResponse.json() as { results?: unknown }
    const sources = normalizeSources(searchData.results)
    if (!sources.length) {
      return NextResponse.json(
        { error: 'لم يعثر البحث على مصادر واضحة لهذا الموضوع. جرّب صياغة أخرى.' },
        { status: 422 },
      )
    }

    const sourceContext = sources.map((source) =>
      '[' + source.index + '] ' + source.title + ' (' + source.domain + ')' +
      (source.publishedDate ? ' — ' + source.publishedDate : '') +
      '\nURL: ' + source.url + '\nمقتطف: ' + source.excerpt
    ).join('\n\n')

    const completion = await provider.zai.chat.completions.create({
      model: provider.model ?? 'glm-4.7',
      temperature: 0.2,
      max_tokens: 1800,
      messages: [
        {
          role: 'system',
          content: [
            'أنت محرر تقارير بحثية باللغة العربية.',
            'اكتب تقريراً منظماً ومفيداً اعتماداً حصراً على المقتطفات والمصادر التي زُودت بها.',
            'لا تخترع بيانات أو أرقاماً أو أسماء مصادر أو روابط.',
            'اربط كل معلومة واقعية بمصدرها باستخدام ترقيم مثل [1] و[2]، ولا تضع إحالة إلا إلى مصدر يدعم العبارة.',
            'ميّز بوضوح بين المعلومات المنقولة والتحليل أو التوصيات.',
            'اذكر عندما تكون الأدلة محدودة أو متعارضة، ولا تدّعِ أن البحث شامل.',
            'اكتب عنواناً وملخصاً تنفيذياً وأقساماً بعناوين واضحة ونقاطاً عملية وخاتمة قصيرة.',
            'لا تكرر قائمة الروابط؛ ستضاف تلقائياً بعد التقرير.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: 'موضوع التقرير: ' + query + '\n\nمصادر البحث المتاحة:\n' + sourceContext,
        },
      ],
    })

    const report = completion.choices?.[0]?.message?.content
    if (typeof report !== 'string' || report.trim().length < 80) {
      return NextResponse.json({ error: 'لم ينتج النموذج تقريراً صالحاً. أعد المحاولة.' }, { status: 502 })
    }

    return NextResponse.json({
      report: report.trim().slice(0, 18000),
      sources: sources.map(({ index, title, url, domain, publishedDate }) => ({
        index, title, url, domain, publishedDate,
      })),
      meta: { provider: provider.label ?? 'text-provider', model: provider.model ?? 'glm-4.7', sourceCount: sources.length },
    })
  } catch {
    // Provider/search errors can contain request details; never echo them
    // to the browser or log credentials from this boundary.
    return NextResponse.json({ error: 'تعذر إنشاء التقرير بسبب مشكلة مؤقتة في البحث أو النموذج.' }, { status: 502 })
  }
}

export const POST = withLogging('POST /api/ai/research-report', __post)
