import { describe, it, expect } from 'vitest'
import { eventTimeLabel } from '../event-times'

describe('eventTimeLabel', () => {
  const startsAt = new Date('2027-01-16T01:00:00Z')

  it('gives the time where the event is, not where the server is', () => {
    expect(eventTimeLabel({ startsAt })).toBe('8:00 PM')
    expect(eventTimeLabel({ startsAt: startsAt.toISOString() }, 'America/Chicago')).toBe('7:00 PM')
  })

  it('does not show a guessed time', () => {
    expect(eventTimeLabel({ startsAt, startTimeUnknown: true })).toBe('Time TBA')
  })
})
