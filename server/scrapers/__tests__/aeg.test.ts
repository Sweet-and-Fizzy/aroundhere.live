import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aegFeedsHeld, fetchAegFeed, parseAegEvents, type AegParseOptions } from '../platforms/aeg'
import { isClosureNotice } from '../utils/closure-notice'

// Trimmed from the combined Bowery Presents feed, captured 2026-12-25
const fixture = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/aeg-events.json'), 'utf8')
)

const SINCLAIR = '124878'
const ROYALE = '125679'
const WEBSTER_HALL = '101385'
const PATCHOGUE = '124771'

const options = (venueId: string, idPrefix = 'test-venue'): AegParseOptions => ({
  venueId,
  timezone: 'America/New_York',
  idPrefix,
  fallbackUrl: 'https://www.example.com/shows',
  now: new Date('2026-12-20T12:00:00Z'),
  until: new Date('2027-09-16T12:00:00Z'),
})

/** One feed event built on a real one, with fields replaced. */
function feedWith(overrides: Record<string, unknown>) {
  const base = fixture.events.find((e: { eventId: string }) => e.eventId === '1639057')
  return { events: [{ ...base, ...overrides }] }
}

describe('parseAegEvents', () => {
  it('keeps only upcoming events at the requested venue', () => {
    const events = parseAegEvents(fixture, options(SINCLAIR)).filter(e => !isClosureNotice(e.title))
    expect(events.map(e => e.title)).toEqual([
      'Jill McCracken Album Release Show',
      'Jess Williamson',
      'The Jack Wharff Band',
    ])
  })

  it('reads the start in the venue time zone', () => {
    const [jill] = parseAegEvents(fixture, options(SINCLAIR))
    // Friday Jan 8, 8:00 PM Eastern
    expect(jill!.startsAt.toISOString()).toBe('2027-01-09T01:00:00.000Z')
    expect(jill!.startTimeUnknown).toBeUndefined()
  })

  it('maps ids, ticket link and the largest picture', () => {
    const jess = parseAegEvents(fixture, options(SINCLAIR, 'the-sinclair'))[1]!
    expect(jess.sourceEventId).toBe('the-sinclair-aeg-1639057')
    expect(jess.ticketUrl).toBe('https://www.axs.com/events/1639057/jess-williamson-tickets')
    expect(jess.sourceUrl).toBe(jess.ticketUrl)
    expect(jess.imageUrl).toMatch(/^https:\/\/images\.discovery-prod\.axs\.com\/.+\.jpg$/)
    const media = fixture.events.find((e: { eventId: string }) => e.eventId === '1639057').media
    const widest = Object.values(media as Record<string, { width: number; file_name: string }>)
      .sort((a, b) => b.width - a.width)[0]!
    expect(jess.imageUrl).toBe(widest.file_name)
  })

  it('leaves the picture out when the feed has none', () => {
    const jack = parseAegEvents(fixture, options(SINCLAIR)).find(e => e.title === 'The Jack Wharff Band')
    expect(jack!.imageUrl).toBeUndefined()
  })

  it('uses the artist bio as the description and names the support acts', () => {
    const [jill] = parseAegEvents(fixture, options(SINCLAIR))
    expect(jill!.description).toMatch(/^<p>With Zola Simone, Ashy Finn<\/p>/)
    expect(jill!.description).toContain('Jill McCracken (they/them) is a force of nature')
    // The venue's per-ticket charity line is the same on every Sinclair show, so it is not used
    expect(jill!.description).not.toContain('Shout Syndicate')
  })

  it('falls back to the feed description when there is no bio', () => {
    const [event] = parseAegEvents(
      feedWith({ bio: '&nbsp;', description: '<p>A long night of songs from the whole catalog, start to finish.</p>' }),
      options(SINCLAIR)
    )
    expect(event!.description).toContain('A long night of songs')
  })

  it('reads door times', () => {
    const [royale] = parseAegEvents(fixture, options(ROYALE))
    expect(royale!.startsAt.toISOString()).toBe('2027-01-09T00:30:00.000Z')
    expect(royale!.doorsAt).toBeInstanceOf(Date)
    expect(royale!.doorsAt!.getTime()).toBeLessThanOrEqual(royale!.startsAt.getTime())
  })

  it('ignores a door time left over from the date a show was moved from', () => {
    const moved = feedWith({ eventDateTime: '2027-03-12T20:00:00', doorDateTime: '2027-01-09T19:00:00' })
    expect(parseAegEvents(moved, options(SINCLAIR))[0]!.doorsAt).toBeUndefined()
    const sameNight = feedWith({ eventDateTime: '2027-03-12T20:00:00', doorDateTime: '2027-03-12T19:00:00' })
    expect(parseAegEvents(sameNight, options(SINCLAIR))[0]!.doorsAt).toEqual(new Date('2027-03-13T00:00:00Z'))
  })

  it('maps the age line', () => {
    expect(parseAegEvents(fixture, options(SINCLAIR))[0]!.ageRestriction).toBe('ALL_AGES')
    expect(parseAegEvents(fixture, options(ROYALE))[0]!.ageRestriction).toBe('EIGHTEEN_PLUS')
    // "All Ages to Enter, 21 & Over to Drink" lets everyone in
    expect(parseAegEvents(fixture, options(PATCHOGUE))[0]!.ageRestriction).toBe('ALL_AGES')
    expect(parseAegEvents(feedWith({ age: '21 & Over' }), options(SINCLAIR))[0]!.ageRestriction).toBe('TWENTY_ONE_PLUS')
    expect(parseAegEvents(feedWith({ age: '16 & Over' }), options(SINCLAIR))[0]!.ageRestriction).toBe('SIXTEEN_PLUS')
    // "All Ages (under 16 with adult)" lets everyone in
    expect(parseAegEvents(feedWith({ age: 'All Ages (under 16 with adult)' }), options(SINCLAIR))[0]!.ageRestriction).toBe('ALL_AGES')
    // 12+ has no value of its own; the venue default applies
    expect(parseAegEvents(feedWith({ age: '12+' }), options(SINCLAIR))[0]!.ageRestriction).toBeUndefined()
  })

  it('treats a $0 price as not given', () => {
    const [jill] = parseAegEvents(fixture, options(SINCLAIR))
    expect(jill!.coverCharge).toBeUndefined()
  })

  it('reads a price range when the feed has one', () => {
    const range = parseAegEvents(feedWith({ ticketPriceLow: '$25.00', ticketPriceHigh: '$30.00' }), options(SINCLAIR))
    expect(range[0]!.coverCharge).toBe('$25-$30')
    const single = parseAegEvents(feedWith({ ticketPriceLow: '$25', ticketPriceHigh: '$25' }), options(SINCLAIR))
    expect(single[0]!.coverCharge).toBe('$25')
    const text = parseAegEvents(feedWith({ ticketPrice: '$20 ADV / $25 DOS' }), options(SINCLAIR))
    expect(text[0]!.coverCharge).toBe('$20 ADV / $25 DOS')
  })

  // The save step takes the saved show down when it sees a notice with the show's ID.
  // Leaving the show out works only on calendars with three or more listings.
  it('passes cancelled and postponed shows on as notices with the show\'s ID', () => {
    const neighbor = parseAegEvents(fixture, options(SINCLAIR)).find(e => e.sourceEventId === 'test-venue-aeg-1669136')!
    expect(neighbor.title).toBe('CANCELLED - Neighbor')
    expect(isClosureNotice(neighbor.title)).toBe(true)

    const postponed = feedWith({ ticketing: { statusId: 3, status: 'Postponed', url: 'https://www.axs.com/x' } })
    const [moved] = parseAegEvents(postponed, options(SINCLAIR))
    expect(moved!.title).toMatch(/^POSTPONED - /)
    expect(isClosureNotice(moved!.title)).toBe(true)

    const titled = feedWith({ title: { eventTitleText: 'POSTPONED - Jess Williamson' } })
    expect(parseAegEvents(titled, options(SINCLAIR)).map(e => e.title)).toEqual(['POSTPONED - Jess Williamson'])
  })

  it('leaves out a cancelled show with no date, which has nothing to match', () => {
    const tbd = feedWith({ eventDateTime: 'TBD', ticketing: { statusId: 2, status: 'Cancelled' } })
    expect(parseAegEvents(tbd, options(SINCLAIR))).toEqual([])
  })

  it.each([
    ['16+ (21+ to drink)', 'SIXTEEN_PLUS'],
    ['18+ / 21+ with ID to drink', 'EIGHTEEN_PLUS'],
    ['21 & Over', 'TWENTY_ONE_PLUS'],
    ['This show is All Ages, 21+ to drink', 'ALL_AGES'],
    ['Under 18 with guardian', undefined],
  ])('takes the age to get in, not the age to drink: %s', (age, expected) => {
    expect(parseAegEvents(feedWith({ age }), options(SINCLAIR))[0]!.ageRestriction).toBe(expected)
  })

  it('leaves out a ticket link that is not a web address', () => {
    const [event] = parseAegEvents(feedWith({ ticketing: { statusId: 1, url: 'javascript://a.com/%0aalert(1)' } }), options(SINCLAIR))
    expect(event!.ticketUrl).toBeUndefined()
    expect(event!.sourceUrl).toBe('https://www.example.com/shows')
  })

  it('reads the rest of the feed past a broken record', () => {
    const { events } = feedWith({ ticketPrice: 25 })
    const read = parseAegEvents({ events: [null, 'x', ...events] }, options(SINCLAIR))
    expect(read).toHaveLength(1)
    expect(read[0]!.coverCharge).toBe('25')
  })

  it('does not invent a time when the feed gives only a date', () => {
    const [event] = parseAegEvents(feedWith({ eventDateTime: '2027-02-01', doorDateTime: null }), options(SINCLAIR))
    expect(event!.startTimeUnknown).toBe(true)
    expect(event!.dateIsLocal).toBe(true)
    expect(event!.startsAt.toISOString()).toBe('2027-02-02T01:00:00.000Z')
    expect(event!.doorsAt).toBeUndefined()
  })

  it('skips events with no date', () => {
    expect(parseAegEvents(feedWith({ eventDateTime: 'TBD' }), options(SINCLAIR))).toEqual([])
  })

  it('says the feed gave the year, so the save step does not move a date a year back', () => {
    const events = parseAegEvents(fixture, options(SINCLAIR))
    expect(events.length).toBeGreaterThan(0)
    for (const event of events) expect(event.yearGiven).toBe(true)
  })

  it('leaves out events past the horizon', () => {
    // Moi dix Mois, December 2027
    expect(parseAegEvents(fixture, options(WEBSTER_HALL))).toEqual([])
    expect(parseAegEvents(fixture, { ...options(WEBSTER_HALL), until: new Date('2028-01-01') })).toHaveLength(1)
  })

  it('trims titles', () => {
    expect(parseAegEvents(fixture, options(PATCHOGUE))[0]!.title).toBe('Night Ranger')
  })

  it('throws when the feed is not the expected shape', () => {
    expect(() => parseAegEvents({ error: 'nope' }, options(SINCLAIR))).toThrow('no events array')
    expect(() => parseAegEvents(null, options(SINCLAIR))).toThrow()
  })
})

describe('fetchAegFeed', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('downloads a shared feed once for venues read in the same run', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(fixture), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const url = 'https://aegwebprod.blob.core.windows.net/json/test-shared/events.json'
    const [a, b] = await Promise.all([fetchAegFeed(url), fetchAegFeed(url)])
    expect(a).toBe(b)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports an HTTP error and does not keep it', async () => {
    const fetchMock = vi.fn(async () => new Response('gone', { status: 404, statusText: 'Not Found' }))
    vi.stubGlobal('fetch', fetchMock)
    const url = 'https://aegwebprod.blob.core.windows.net/json/test-missing/events.json'
    await expect(fetchAegFeed(url)).rejects.toThrow('HTTP 404')
    await expect(fetchAegFeed(url)).rejects.toThrow('HTTP 404')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('lets go of the feed once the run is over', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock = vi.fn(async () => new Response(JSON.stringify(fixture), { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)
      // Its own host, so the polite pause after the other tests' requests does not apply
      const url = 'https://feed-expiry.example/events.json'
      const download = fetchAegFeed(url)
      await vi.advanceTimersByTimeAsync(2000)
      await download
      expect(aegFeedsHeld()).toContain(url)
      await vi.advanceTimersByTimeAsync(11 * 60 * 1000)
      expect(aegFeedsHeld()).not.toContain(url)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up on a download that does not finish', async () => {
    let signal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal ?? undefined
      return new Response(JSON.stringify(fixture), { status: 200 })
    }))
    await fetchAegFeed('https://feed-timeout.example/events.json')
    expect(signal).toBeInstanceOf(AbortSignal)
  })
})
