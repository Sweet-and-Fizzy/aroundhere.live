import { describe, it, expect } from 'vitest'
import { CLOSED, parseFameStart } from '../venues/fame'

const ET = 'America/New_York'

describe('Fame calendar', () => {
  it('reads the start time from the details line', () => {
    expect(parseFameStart('2026-12-12', 'Saturday, 12 December  12:30 pm', ET)).toEqual({
      startsAt: new Date('2026-12-12T17:30:00Z'),
      startTimeUnknown: false,
    })
  })

  it.each([undefined, 'Saturday, 12 December'])('marks the time unknown for %j', details => {
    expect(parseFameStart('2026-12-12', details, ET)).toEqual({
      startsAt: new Date('2026-12-13T01:00:00Z'),
      startTimeUnknown: true,
    })
  })

  it('recognizes days the venue is closed', () => {
    expect(['CLOSED', 'Closed for Private Event'].every(title => CLOSED.test(title))).toBe(true)
    expect(CLOSED.test('Disclosed Secrets')).toBe(false)
  })
})
