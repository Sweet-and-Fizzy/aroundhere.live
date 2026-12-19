import { describe, it, expect } from 'vitest'
import { compactTimeLabel, TIME_UNKNOWN_HINT } from '../compactTime'

const format = () => '10:30 PM'

describe('the time shown in the narrow list column', () => {
  it('shows the formatted time', () => {
    expect(compactTimeLabel({ startTimeUnknown: false }, format)).toEqual({ text: '10:30 PM', hint: undefined })
  })

  it('shows TBA with an explanation when the time is not confirmed', () => {
    expect(compactTimeLabel({ startTimeUnknown: true }, format)).toEqual({ text: 'TBA', hint: TIME_UNKNOWN_HINT })
  })

  it('shows TBA when there is no time to format', () => {
    expect(compactTimeLabel({}, () => null)).toEqual({ text: 'TBA', hint: undefined })
  })

  it('never shows text wider than the longest clock time', () => {
    const { text } = compactTimeLabel({ startTimeUnknown: true }, format)
    expect(text.length).toBeLessThanOrEqual('12:30 PM'.length)
  })
})
