import { describe, it, expect } from 'vitest'
import { areaSampleCount, areaSampleExpander, areaSampleHeading, areaSampleQuery, areaSamplePreview, areaSampleUpcoming } from '../areaSample'

const now = new Date('2026-12-23T23:30:00Z') // Wednesday 6:30pm in New York

const event = (id: string, startsAt: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug: id,
  title: `Show ${id}`,
  startsAt,
  venue: { name: 'Iron Horse' },
  ...extra,
})

describe('areaSampleQuery', () => {
  it('asks the public events list for the coming seven days in that area', () => {
    expect(areaSampleQuery('pioneer-valley', now)).toEqual({
      regions: 'pioneer-valley',
      startDate: '2026-12-23',
      endDate: '2026-12-29',
      limit: '30',
      musicOnly: 'false',
    })
  })

  it('asks for nothing the public list does not already offer', () => {
    expect(Object.keys(areaSampleQuery('pioneer-valley', now)).sort()).toEqual(['endDate', 'limit', 'musicOnly', 'regions', 'startDate'])
  })

  it('asks for every kind of event, as the email lists them all', () => {
    const query = areaSampleQuery('pioneer-valley', now)
    expect(query.musicOnly).toBe('false')
    expect(query).not.toHaveProperty('nonMusicOnly')
  })

  it('uses the day it is where the events are, not in UTC', () => {
    expect(areaSampleQuery('pioneer-valley', new Date('2026-12-24T03:00:00Z')).startDate).toBe('2026-12-23')
  })
})

describe('areaSampleUpcoming', () => {
  it('leaves out anything that has already started, as the email does', () => {
    const upcoming = areaSampleUpcoming([event('earlier-today', '2026-12-23T20:00:00Z'), event('tonight', '2026-12-24T01:00:00Z')], now)
    expect(upcoming.map(e => e.id)).toEqual(['tonight'])
  })

  it('counts each event once when pages overlap', () => {
    const upcoming = areaSampleUpcoming([event('a', '2026-12-26T01:00:00Z'), event('a', '2026-12-26T01:00:00Z')], now)
    expect(upcoming.map(e => e.id)).toEqual(['a'])
  })
})

describe('areaSamplePreview', () => {
  const withArtist = { eventArtists: [{ artist: { name: 'The Retromatics' } }] }

  it('shows four at most', () => {
    const events = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => event(id, `2026-12-26T0${i}:00:00Z`))
    expect(areaSamplePreview(events, now).map(e => e.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('prefers events with a linked artist over notices with none', () => {
    const events = [
      event('notice-1', '2026-12-24T17:00:00Z'),
      event('notice-2', '2026-12-24T18:00:00Z'),
      ...['a', 'b', 'c', 'd'].map((id, i) => event(id, `2026-12-2${5 + i}T01:00:00Z`, withArtist)),
    ]
    expect(areaSamplePreview(events, now).map(e => e.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('fills up with the rest by date, and shows the four in the order the email lists them', () => {
    const events = [
      event('notice-1', '2026-12-24T17:00:00Z'),
      event('band-1', '2026-12-25T01:00:00Z', withArtist),
      event('notice-2', '2026-12-25T17:00:00Z'),
      event('band-2', '2026-12-26T01:00:00Z', withArtist),
      event('notice-3', '2026-12-26T17:00:00Z'),
      event('band-3', '2026-12-27T01:00:00Z', withArtist),
    ]
    expect(areaSamplePreview(events, now).map(e => e.id)).toEqual(['notice-1', 'band-1', 'band-2', 'band-3'])
  })

  it('never shows something that has already started', () => {
    expect(areaSamplePreview([event('earlier-today', '2026-12-23T20:00:00Z', withArtist)], now)).toEqual([])
  })

  it('is empty when there is nothing on', () => {
    expect(areaSamplePreview([], now)).toEqual([])
  })
})

describe('areaSampleCount', () => {
  it("is the week's total less what has already started today", () => {
    const firstPage = [event('earlier-today', '2026-12-23T20:00:00Z'), event('tonight', '2026-12-24T01:00:00Z')]
    expect(areaSampleCount(47, firstPage, now)).toBe(46)
  })

  it('is never below zero', () => {
    expect(areaSampleCount(0, [], now)).toBe(0)
  })
})

describe('areaSampleExpander', () => {
  it('offers the rest of the week when there is more than the preview shows', () => {
    expect(areaSampleExpander(47, 4)).toEqual({ more: 'and 43 more', showAll: 'Show all 47' })
  })

  it('offers nothing when the preview already shows everything', () => {
    expect(areaSampleExpander(4, 4)).toBeNull()
    expect(areaSampleExpander(0, 0)).toBeNull()
  })
})

describe('areaSampleQuery paging', () => {
  it('asks for a first page by default', () => {
    expect(areaSampleQuery('pioneer-valley', now)).not.toHaveProperty('offset')
  })

  it('asks for the largest page the list gives, from where the last one ended', () => {
    expect(areaSampleQuery('pioneer-valley', now, 30)).toMatchObject({ offset: '30', limit: '100', regions: 'pioneer-valley' })
  })
})

describe('areaSampleHeading', () => {
  it('gives the total for the week and the area as the site writes it', () => {
    expect(areaSampleHeading(47, 'the Pioneer Valley')).toBe('This week: 47 events in the Pioneer Valley, including')
    expect(areaSampleHeading(5, 'Hartford')).toBe('This week: 5 events in Hartford, including')
  })

  it('leaves the number out when it is under five', () => {
    expect(areaSampleHeading(4, 'the Berkshires')).toBe("This week's would include")
    expect(areaSampleHeading(1, 'the Berkshires')).toBe("This week's would include")
  })

  it('leaves the number out without an area name', () => {
    expect(areaSampleHeading(47, null)).toBe("This week's would include")
  })
})
