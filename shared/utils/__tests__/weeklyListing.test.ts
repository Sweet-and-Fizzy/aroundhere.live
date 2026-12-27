import { describe, it, expect } from 'vitest'
import { eventTimeLabel, weeklyListingDays } from '../weeklyListing'

// The listing rows of the Wednesday email: grouped under a heading per day,
// each row a time, a title and a venue. The email and the sample on
// "Choose your area" both build theirs here.

const event = (id: string, startsAt: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug: `slug-${id}`,
  title: `Show ${id}`,
  startsAt: new Date(startsAt),
  venue: { name: 'Iron Horse' },
  ...extra,
})

describe('weeklyListingDays', () => {
  it('groups events under a heading for each day, in date order', () => {
    const days = weeklyListingDays([
      event('a', '2026-12-26T01:00:00Z'),
      event('b', '2026-12-26T02:30:00Z'),
      event('c', '2026-12-27T00:00:00Z'),
    ], 'America/New_York')

    expect(days.map(day => day.dayLabel)).toEqual(['Friday, Dec 25', 'Saturday, Dec 26'])
    expect(days.map(day => day.events.map(e => e.id))).toEqual([['a', 'b'], ['c']])
  })

  it('gives each row its time, title, venue and address', () => {
    const [day] = weeklyListingDays([event('a', '2026-12-26T01:00:00Z')], 'America/New_York')
    expect(day!.events).toEqual([{ id: 'a', time: '8:00 PM', title: 'Show a', venue: 'Iron Horse', slug: 'slug-a' }])
    expect(day!.date).toEqual(new Date('2026-12-26T01:00:00Z'))
  })

  it('accepts dates as text, as the site receives them', () => {
    const [day] = weeklyListingDays([event('a', '', { startsAt: '2026-12-26T01:00:00.000Z' })], 'America/New_York')
    expect(day!.dayLabel).toBe('Friday, Dec 25')
    expect(day!.events[0]!.time).toBe('8:00 PM')
  })

  it("uses the area's timezone for the day and the time", () => {
    const [day] = weeklyListingDays([event('a', '2026-12-26T05:30:00Z')], 'America/Chicago')
    expect(day!.dayLabel).toBe('Friday, Dec 25')
    expect(day!.events[0]!.time).toBe('11:30 PM')
  })

  it('says so when the time is not known', () => {
    const [day] = weeklyListingDays([event('a', '2026-12-26T01:00:00Z', { startTimeUnknown: true })], 'America/New_York')
    expect(day!.events[0]!.time).toBe('Time TBA')
  })

  it('names the place for an event with no venue, and TBA with neither', () => {
    const [day] = weeklyListingDays([
      event('a', '2026-12-26T01:00:00Z', { venue: null, locationName: 'Town Common' }),
      event('b', '2026-12-26T02:00:00Z', { venue: null }),
    ], 'America/New_York')
    expect(day!.events.map(e => e.venue)).toEqual(['Town Common', 'TBA'])
  })

  it('puts events in time order whatever order they arrive in', () => {
    const days = weeklyListingDays([
      event('late', '2026-12-27T02:00:00Z'),
      event('early', '2026-12-26T01:00:00Z'),
      event('mid', '2026-12-27T00:00:00Z'),
    ], 'America/New_York')
    expect(days.flatMap(day => day.events.map(e => e.id))).toEqual(['early', 'mid', 'late'])
  })

  it('names the kind of anything that is not music', () => {
    const [day] = weeklyListingDays([
      event('band', '2026-12-26T01:00:00Z', { eventType: 'MUSIC', isMusic: true }),
      event('comic', '2026-12-26T02:00:00Z', { eventType: 'COMEDY', isMusic: false }),
      event('mic', '2026-12-26T03:00:00Z', { eventType: 'OPEN_MIC', isMusic: true }),
      event('odd', '2026-12-26T04:00:00Z', { eventType: 'OTHER', isMusic: false }),
      event('unknown', '2026-12-26T04:30:00Z'),
    ], 'America/New_York')
    expect(day!.events.map(e => e.kind)).toEqual([undefined, 'Comedy', undefined, undefined, undefined])
  })

  it('is empty when there is nothing on', () => {
    expect(weeklyListingDays([], 'America/New_York')).toEqual([])
  })
})

describe('eventTimeLabel', () => {
  it('defaults to New York time', () => {
    expect(eventTimeLabel({ startsAt: new Date('2026-12-26T01:00:00Z') })).toBe('8:00 PM')
  })
})
