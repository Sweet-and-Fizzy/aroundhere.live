import { describe, it, expect } from 'vitest'
import { MARK, WORDMARK, logoLayout } from '../logo'

describe('the header logo: the animated mark joined to the wordmark', () => {
  const layout = logoLayout()
  const scale = layout.mark.width / MARK.width

  it('keeps the mark\'s proportions', () => {
    expect(layout.mark.width / layout.mark.height).toBeCloseTo(MARK.width / MARK.height, 6)
  })

  it('draws the mark\'s line as thick as the bar of the A it runs into', () => {
    expect(MARK.strokeWidth * scale).toBeCloseTo(WORDMARK.barBottom - WORDMARK.barTop, 6)
  })

  it('puts the mark\'s last line on the bar of the A', () => {
    const lineCentre = layout.mark.y + MARK.endLineY * scale
    expect(lineCentre).toBeCloseTo((WORDMARK.barTop + WORDMARK.barBottom) / 2, 6)
  })

  it('ends the mark\'s line inside the left leg of the A, so there is no gap', () => {
    const lineEnd = layout.mark.x + layout.mark.width
    expect(lineEnd).toBeGreaterThan(WORDMARK.legOuterX)
    expect(lineEnd).toBeLessThan(WORDMARK.legInnerX)
  })

  it('frames the whole of both', () => {
    const [x, y, width, height] = layout.viewBox.split(' ').map(Number) as [number, number, number, number]
    expect(x).toBeLessThanOrEqual(layout.mark.x)
    expect(y).toBeLessThanOrEqual(layout.mark.y)
    expect(x + width).toBeGreaterThanOrEqual(WORDMARK.right)
    expect(y + height).toBeGreaterThanOrEqual(layout.mark.y + layout.mark.height)
    expect(y).toBeLessThanOrEqual(WORDMARK.top)
    expect(y + height).toBeGreaterThanOrEqual(WORDMARK.bottom)
  })

  it('fits beside the menu button on a 320px phone at the header\'s size', () => {
    // 320 wide, 16px padding each side, a 40px button pulled 8px into the padding, a 16px gap
    const room = 320 - 32 - 40 + 8 - 16
    expect(layout.widthAt(layout.height)).toBeLessThanOrEqual(room)
  })
})
