import { describe, expect, it } from 'vitest'
import { heuristicMode } from './router'

describe('Arabic MIDAD agent intent routing', () => {
  it('keeps Arabic greetings conversational', () => {
    expect(heuristicMode('السلام عليكم')).toMatchObject({ mode: 'discuss', confidence: 'high' })
  })
  it('routes Arabic design briefs to create', () => {
    expect(heuristicMode('أريد تصميم منشور إنستغرام لمقهى جديد')).toMatchObject({ mode: 'create', confidence: 'high' })
  })
  it('routes Arabic critique requests to review', () => {
    expect(heuristicMode('راجع التصميم وحدد الأخطاء')).toMatchObject({ mode: 'review', confidence: 'high' })
  })
  it('routes Arabic element changes to edit', () => {
    expect(heuristicMode('غيّر لون العنوان إلى الأزرق')).toMatchObject({ mode: 'edit', confidence: 'high' })
  })
  it('routes MIDAD product questions to discuss', () => {
    expect(heuristicMode('كيف تعمل منصة مِداد؟')).toMatchObject({ mode: 'discuss', confidence: 'high' })
  })
})