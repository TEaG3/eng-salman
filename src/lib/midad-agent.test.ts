import { describe, expect, it } from 'vitest'
import { getMidadTemplate, searchMidadTemplates } from './midad-agent'
import { TEMPLATES } from './templates'

describe('MIDAD agent catalogue', () => {
  it('uses the real 366-template editor catalogue', () => {
    expect(TEMPLATES).toHaveLength(366)
    expect(searchMidadTemplates('', 12)).toHaveLength(12)
  })

  it('returns only real matching templates with applicable dimensions', () => {
    const first = TEMPLATES[0]
    const matches = searchMidadTemplates(first.name, 4)
    expect(matches.length).toBeGreaterThan(0)
    expect(matches[0]).toMatchObject({ id: first.slug, name: first.name, category: first.category, width: first.width, height: first.height })
  })

  it('maps Arabic social-design terms to the real social catalogue', () => {
    const matches = searchMidadTemplates('منشور إنستغرام', 12)
    expect(matches.length).toBeGreaterThan(0)
    expect(matches.every((template) => template.category.toLowerCase() === 'social')).toBe(true)
  })

  it('resolves a template by its exact editor slug', () => {
    const first = TEMPLATES[0]
    expect(getMidadTemplate(first.slug)?.slug).toBe(first.slug)
    expect(getMidadTemplate('not-a-real-template')).toBeUndefined()
  })
})