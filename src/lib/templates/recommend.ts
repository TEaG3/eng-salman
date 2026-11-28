import type { TemplateDef } from './helpers'

export interface TemplateRecommendation {
  slug: string
  name: string
  category: string
  width: number
  height: number
  accent: string
  score: number
  reasons: string[]
}

interface IntentRule {
  category: string
  label: string
  pattern: RegExp
}

const INTENTS: IntentRule[] = [
  { category: 'logo', label: 'هوية وشعار', pattern: /\b(logo|brand identity|branding)\b|شعار|هوية|علامة تجارية|لوجو/ },
  { category: 'presentation', label: 'عرض تقديمي', pattern: /\b(presentation|slides?|pitch deck|deck)\b|عرض تقديمي|شرائح|برزنتيشن|تقديم مشروع|عرض مشروع/ },
  { category: 'thumbnail', label: 'صورة مصغّرة', pattern: /\b(youtube|thumbnail|video cover)\b|يوتيوب|صورة مصغرة|غلاف فيديو/ },
  { category: 'print', label: 'مطبوعات', pattern: /\b(poster|flyer|brochure|menu|print|invitation)\b|ملصق|بوستر|منشور مطبوع|بروشور|مطوية|قائمة طعام|منيو|دعوة/ },
  { category: 'document', label: 'مستند', pattern: /\b(resume|cv|report|document|proposal|invoice)\b|سيرة ذاتية|تقرير|مستند|مقترح|فاتورة|بحث/ },
  { category: 'social', label: 'منشور اجتماعي', pattern: /\b(instagram|facebook|social|post|story|reel|campaign|ad)\b|انستغرام|إنستغرام|انستا|فيسبوك|منشور|بوست|قصة|ستوري|ريلز|حملة|إعلان|اعلان/ },
]

const FORMAT_SIZES: { pattern: RegExp; width: number; height: number; label: string }[] = [
  { pattern: /\b(story|reel)\b|ستوري|قصة|ريلز/, width: 1080, height: 1920, label: 'مقاس عمودي مناسب للقصص والريلز' },
  { pattern: /\b(instagram|square|post)\b|انستغرام|إنستغرام|بوست|منشور/, width: 1080, height: 1080, label: 'مقاس مربع مناسب للمنشورات' },
  { pattern: /\b(presentation|slides?|pitch|deck)\b|عرض تقديمي|شرائح|برزنتيشن/, width: 1920, height: 1080, label: 'مقاس أفقي مناسب للشرائح' },
  { pattern: /\b(youtube|thumbnail)\b|يوتيوب|صورة مصغرة/, width: 1280, height: 720, label: 'مقاس أفقي مناسب لصور الفيديو' },
  { pattern: /\b(a4|poster|flyer|brochure|menu)\b|A4|ملصق|بوستر|بروشور|مطوية|منيو|قائمة طعام/, width: 1240, height: 1754, label: 'مقاس طباعة عمودي قريب من A4' },
]

const SYNONYMS: Record<string, string[]> = {
  قهوة: ['coffee', 'cafe', 'café', 'brew'],
  كوفي: ['coffee', 'cafe', 'café'],
  مطعم: ['restaurant', 'food', 'menu'],
  طعام: ['food', 'restaurant', 'menu'],
  متجر: ['shop', 'store', 'sale'],
  بيع: ['sale', 'shop', 'commerce'],
  عقار: ['real estate', 'property', 'architecture'],
  عقارات: ['real estate', 'property'],
  تقنية: ['technology', 'tech', 'software'],
  شركة: ['business', 'corporate', 'company'],
  تعليم: ['education', 'school', 'course'],
  سفر: ['travel', 'tourism'],
  رياضة: ['fitness', 'sport', 'gym'],
  جمال: ['beauty', 'salon', 'cosmetics'],
  زفاف: ['wedding', 'invitation'],
  رمضان: ['ramadan', 'eid'],
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function words(value: string): string[] {
  return normalize(value).split(/\s+/).filter((word) => word.length > 1)
}

function templateSearchText(template: TemplateDef): string {
  const pageText = template.pages.flatMap((page) => page.elements ?? [])
    .map((element) => 'text' in element && typeof element.text === 'string' ? element.text : '')
    .join(' ')
  const fieldText = (template.fields ?? []).map((field) => [field.key, field.example].join(' ')).join(' ')
  return normalize([template.slug, template.name, template.category, pageText, fieldText].join(' '))
}

function inferIntent(description: string): IntentRule | undefined {
  return INTENTS.find((intent) => intent.pattern.test(description))
}

function inferDimensions(description: string): { width: number; height: number; label?: string } | undefined {
  const explicit = description.match(/(\d{3,5})\s*[x×]\s*(\d{3,5})/i)
  if (explicit) {
    const width = Number(explicit[1])
    const height = Number(explicit[2])
    if (width >= 40 && height >= 40 && width <= 8000 && height <= 8000) return { width, height }
  }
  return FORMAT_SIZES.find((preset) => preset.pattern.test(description))
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))]
}

/** Deterministic local scoring across the built-in library (no model/key required). */
export function rankTemplates(
  description: string,
  templates: TemplateDef[],
  limit = 6,
): TemplateRecommendation[] {
  const query = normalize(description)
  if (!query) return []

  const intent = inferIntent(description)
  const dimensions = inferDimensions(description)
  const queryWords = words(description)
  const expanded = unique(queryWords.flatMap((word) => [word, ...(SYNONYMS[word] ?? [])]))
  const candidates = templates.map((template) => {
    const searchable = templateSearchText(template)
    const matched = expanded.filter((word) => word.length > 2 && searchable.includes(normalize(word)))
    const exactName = normalize(template.name) && query.includes(normalize(template.name)) ? 18 : 0
    const categoryScore = intent ? (template.category === intent.category ? 34 : 0) : 0
    const keywordScore = Math.min(34, matched.length * 6)
    let dimensionScore = 0
    let dimensionReason = ''
    if (dimensions) {
      const ratio = template.width / template.height
      const targetRatio = dimensions.width / dimensions.height
      const ratioDelta = Math.abs(Math.log(ratio / targetRatio))
      dimensionScore = Math.max(0, 22 - ratioDelta * 18)
      if (template.width === dimensions.width && template.height === dimensions.height) dimensionScore += 8
      if (ratioDelta < 0.04) dimensionReason = 'نسبة الأبعاد قريبة جداً من المقاس المطلوب'
      else if (ratioDelta < 0.18) dimensionReason = 'نسبة الأبعاد مناسبة تقريباً للمقاس المطلوب'
    }
    const pageCount = description.match(/\b(\d{1,2})\s*(?:pages?|slides?)\b|(\d{1,2})\s*(?:صفحات|شرائح)/i)
    const requestedPages = Number(pageCount?.[1] ?? pageCount?.[2] ?? 0)
    const templatePages = template.pages.length
    const pageScore = requestedPages > 0 ? (templatePages === requestedPages ? 12 : Math.max(0, 5 - Math.abs(templatePages - requestedPages) * 2)) : 0
    const score = Math.min(100, Math.round(categoryScore + keywordScore + dimensionScore + pageScore + exactName))
    const reasons = unique([
      intent && template.category === intent.category ? 'ينتمي إلى فئة ' + intent.label + ' المطلوبة' : '',
      matched.length ? 'يتوافق مع موضوع المشروع: ' + matched.slice(0, 3).join('، ') : '',
      dimensionReason,
      requestedPages > 0 && templatePages === requestedPages ? 'يحتوي على ' + templatePages + ' صفحات كما طلبت' : '',
    ])
    return {
      slug: template.slug,
      name: template.name,
      category: template.category,
      width: template.width,
      height: template.height,
      accent: template.accent,
      score,
      reasons: reasons.length ? reasons : ['قالب متاح للمقارنة؛ راجع المعاينة قبل الاختيار'],
    }
  })

  return candidates
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, Math.max(1, Math.min(12, limit)))
}
