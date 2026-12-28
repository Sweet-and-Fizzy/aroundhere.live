import { describe, expect, it } from 'vitest'
import { showBackToTop } from '../backToTop'

describe('showBackToTop', () => {
  it('stays hidden near the top of the page', () => {
    expect(showBackToTop(0, 800)).toBe(false)
    expect(showBackToTop(1199, 800)).toBe(false)
  })

  it('appears once the visitor has scrolled a screen and a half', () => {
    expect(showBackToTop(1200, 800)).toBe(true)
    expect(showBackToTop(5000, 800)).toBe(true)
  })

  it('stays hidden when the window has no height yet', () => {
    expect(showBackToTop(500, 0)).toBe(false)
  })
})
