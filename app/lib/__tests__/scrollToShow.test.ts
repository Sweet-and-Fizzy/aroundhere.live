import { describe, expect, it } from 'vitest'
import { scrollToShow } from '../scrollToShow'

const view = { top: 100, bottom: 700 }

describe('how far to scroll the filters to show a section that was just opened', () => {
  it('is nothing when it is all in view', () => {
    expect(scrollToShow({ top: 150, bottom: 600 }, view)).toBe(0)
  })

  it('is just enough when its foot is below the view', () => {
    expect(scrollToShow({ top: 400, bottom: 850 }, view)).toBe(150)
  })

  it('stops with its heading at the top when it is taller than the view', () => {
    expect(scrollToShow({ top: 400, bottom: 1600 }, view)).toBe(300)
  })

  it('goes back up when its heading is above the view', () => {
    expect(scrollToShow({ top: 40, bottom: 300 }, view)).toBe(-60)
  })
})
