import { describe, expect, it } from 'vitest'
import { rankTemplates } from './recommend'
import type { TemplateDef } from './helpers'

function template(overrides: Partial<TemplateDef>): TemplateDef {
  return {
    slug: 'generic',
    name: 'Generic Layout',
    category: 'social',
    width: 1080,
    height: 1080,
    accent: '#123456',
    pages: [{ id: 'p1', elements: [{ id: 't1', type: 'text', x: 0, y: 0, width: 200, height: 50, text: 'Generic social content', fontSize: 20, fontFamily: 'Inter', fill: '#000000' }] }],
    ...overrides,
  } as TemplateDef
}

describe('rankTemplates', () => {
  const templates = [
    template({ slug: 'coffee-brew', name: 'Coffee Promo', category: 'social', pages: [{ id: 'p1', elements: [{ id: 't1', type: 'text', x: 0, y: 0, width: 200, height: 50, text: 'Coffee launch fresh brew', fontSize: 20, fontFamily: 'Inter', fill: '#000000' }] }] as TemplateDef['pages'] }),
    template({ slug: 'pitch-deck', name: 'Startup Pitch Deck', category: 'presentation', width: 1920, height: 1080 }),
    template({ slug: 'story', name: 'New Product Story', category: 'social', width: 1080, height: 1920 }),
    template({ slug: 'logo', name: 'Minimal Brand Logo', category: 'logo', width: 1000, height: 1000 }),
  ]

  it('prioritizes relevant presentation templates for Arabic briefs', () => {
    const ranked = rankTemplates('أريد عرض تقديمي لمشروع تقني من خمس شرائح', templates)
    expect(ranked[0].slug).toBe('pitch-deck')
    expect(ranked[0].reasons.some((reason) => reason.includes('عرض تقديمي'))).toBe(true)
  })

  it('matches story aspect ratio and format', () => {
    const ranked = rankTemplates('صمم ستوري انستغرام لمنتج جديد', templates)
    expect(ranked[0].slug).toBe('story')
    expect(ranked[0].reasons.some((reason) => reason.includes('الأبعاد'))).toBe(true)
  })

  it('uses related topic words for semantic hints without a model', () => {
    const ranked = rankTemplates('إعلان قهوة لمقهى جديد', templates)
    expect(ranked[0].slug).toBe('coffee-brew')
  })

  it('returns no recommendation for blank input and respects result limit', () => {
    expect(rankTemplates('   ', templates)).toEqual([])
    expect(rankTemplates('منشور جديد', templates, 2)).toHaveLength(2)
  })
})
