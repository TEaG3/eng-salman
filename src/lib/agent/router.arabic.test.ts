import { describe, expect, it } from 'vitest'
import { heuristicMode } from './router'

describe('heuristicMode — Arabic requests', () => {
  it('classifies creation briefs', () => {
    expect(heuristicMode('أنشئ منشور إنستغرام لإطلاق مقهى جديد')).toEqual({ mode: 'create', confidence: 'high' })
  })

  it('classifies specific changes as edits', () => {
    expect(heuristicMode('غيّر لون العنوان إلى الأزرق')).toEqual({ mode: 'edit', confidence: 'high' })
  })

  it('classifies professional refinement as improve', () => {
    expect(heuristicMode('حسّن هذا التصميم واجعله أكثر احترافية')).toEqual({ mode: 'improve', confidence: 'high' })
  })

  it('classifies critique and requested findings as read-only review', () => {
    expect(heuristicMode('افحص التصميم واكتب تقريراً بالمشكلات')).toEqual({ mode: 'review', confidence: 'high' })
  })

  it('classifies design questions as explain', () => {
    expect(heuristicMode('ما الخط المستخدم في هذا التصميم؟')).toEqual({ mode: 'explain', confidence: 'high' })
  })

  it('classifies explicit planning requests', () => {
    expect(heuristicMode('اقترح خطة لتصميم عرض تقديمي')).toEqual({ mode: 'plan', confidence: 'high' })
  })

  it('treats writing copy for the existing design as an edit', () => {
    expect(heuristicMode('اكتب نصاً إعلانياً لهذا التصميم')).toEqual({ mode: 'edit', confidence: 'high' })
  })
})
