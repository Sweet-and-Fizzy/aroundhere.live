import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pages: Record<string, string | undefined> = {}
const asked: string[] = []
vi.mock('../utils/polite-fetch', () => ({
  politeFetchText: async (url: string) => {
    asked.push(url)
    if (pages[url] === undefined) throw new Error(`HTTP 504 Gateway Timeout from ${url}`)
    return pages[url]
  },
}))

const { LizardLoungeScraper } = await import('../venues/lizard-lounge')

const SITE = 'https://lizardloungeclub.com'
const month = (name: string) => `${SITE}/events/month/${name}/`

interface Listing { id: number, name: string, slug: string, start: string, end?: string, price?: string, about?: string, status?: string }
/** A month as the plugin draws it: a grid of days, and the same events as data */
const page = (shown: string, listings: Listing[]) => `
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[]}</script>
  <script type="application/ld+json">${JSON.stringify(listings.map(l => ({
    '@type': 'Event',
    'name': l.name,
    'description': l.about ?? '',
    'image': `${SITE}/${l.slug}.jpg`,
    'url': `${SITE}/event/${l.slug}/`,
    'eventStatus': `https://schema.org/${l.status ?? 'EventScheduled'}`,
    'startDate': l.start,
    'endDate': l.end,
    ...(l.price ? { offers: { '@type': 'Offer', 'price': l.price } } : {}),
  })))}</script>
  <div class="tribe-events-calendar-month__day" aria-labelledby="tribe-events-calendar-day-${shown}-15">${listings.map(l => `
    <article class="tribe-events-calendar-month__calendar-event post-${l.id} tribe_events">
      <a class="tribe-events-calendar-month__calendar-event-title-link" href="${SITE}/event/${l.slug}/">${l.name}</a>
    </article>`).join('')}</div>`

const old = { id: 1, name: 'Last Week', slug: 'last-week', start: '2026-12-20T19:00:00-05:00' }
const nye = {
  id: 2, name: 'Ward Hayden &amp; The Outliers NYE', slug: 'nye', start: '2026-12-31T21:00:00-05:00', end: '2027-01-01T00:00:00-05:00',
  price: '$30.00 - $50.00', about: '&lt;p&gt;Doors 8 Showtime 9 Ward Hayden &amp; The Outliers\\\' 70s ring [...]&lt;/p&gt;\\n',
}
const kabir = { id: 3, name: 'Kabir Sen', slug: 'kabir', start: '2027-01-02T21:00:00-05:00' }
const poetry = { id: 4, name: 'Poetry Jam', slug: 'poetry', start: '2027-01-31T19:00:00-05:00' }

describe('Lizard Lounge', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T18:00:00-05:00'), shouldAdvanceTime: true })
    for (const url of Object.keys(pages)) pages[url] = undefined
    asked.length = 0
    pages[`${SITE}/calendar/`] = page('2026-12', [old, nye, kabir])
  })

  afterEach(() => { vi.useRealTimers() })

  it('reads this month and the five after it, each show once', async () => {
    pages[month('2027-01')] = page('2027-01', [nye, kabir, poetry])
    for (const name of ['2027-02', '2027-03', '2027-04', '2027-05']) pages[month(name)] = page(name, [])

    const result = await new LizardLoungeScraper().scrape()

    expect(asked).toEqual([`${SITE}/calendar/`, ...['2027-01', '2027-02', '2027-03', '2027-04', '2027-05'].map(month)])
    expect(result).toMatchObject({ success: true, listedThrough: undefined })
    expect(result.events.map(e => e.title)).toEqual(['Ward Hayden & The Outliers NYE', 'Kabir Sen', 'Poetry Jam'])
    expect(result.events[0]).toMatchObject({
      startsAt: new Date('2026-12-31T21:00:00-05:00'),
      endsAt: new Date('2027-01-01T00:00:00-05:00'),
      description: 'Doors 8 Showtime 9 Ward Hayden &amp; The Outliers\' 70s ring…',
      coverCharge: '$30 - $50',
      ticketUrl: `${SITE}/event/nye/`,
      sourceUrl: `${SITE}/event/nye/`,
      sourceEventId: 'lizard-lounge-tribe-2',
      imageUrl: `${SITE}/nye.jpg`,
    })
  })

  it('stops at a month that will not open, and says how far it read, so later saved shows stay', async () => {
    pages[month('2027-01')] = page('2027-01', [nye, kabir, poetry])

    const scraper = new LizardLoungeScraper()
    const result = await scraper.scrape()

    // Tried twice, and no further month after it
    expect(asked.slice(2)).toEqual([month('2027-02'), month('2027-02')])
    expect(result).toMatchObject({ success: true, listedThrough: new Date(poetry.start) })
    expect(result.events).toHaveLength(3)

    // The same scraper runs every night: one short night does not mark the next
    for (const name of ['2027-02', '2027-03', '2027-04', '2027-05']) pages[month(name)] = page(name, [])
    expect((await scraper.scrape()).listedThrough).toBeUndefined()
  })

  it('fails when this month will not open, or a page has no calendar on it', async () => {
    pages[`${SITE}/calendar/`] = undefined
    expect(await new LizardLoungeScraper().scrape()).toMatchObject({ success: false, events: [] })

    pages[`${SITE}/calendar/`] = page('2026-12', [nye])
    pages[month('2027-01')] = '<h1>Back soon</h1>'
    expect(await new LizardLoungeScraper().scrape()).toMatchObject({ success: false, events: [] })
  })

  it('reads a show drawn across several days, and drops an end the club got wrong', async () => {
    // Typed as ending a month late, which the calendar draws as a bar across the days
    pages[`${SITE}/calendar/`] = page('2026-12', [{ id: 7, name: 'Wailer Wednesdays', slug: 'wailer', start: '2027-01-06T20:00:00-05:00', end: '2027-02-06T23:00:00-05:00' }])
      .replace('calendar-event post-7', 'multiday-event post-7')
      .replace('calendar-event-title-link', 'multiday-event-hidden-link')

    const result = await new LizardLoungeScraper().scrape()

    expect(result.failedUrls).toEqual([])
    expect(result.events).toMatchObject([{ sourceEventId: 'lizard-lounge-tribe-7', endsAt: undefined }])
  })

  it('fails on a page showing another month, such as an old copy just after the month turns', async () => {
    vi.setSystemTime(new Date('2027-01-01T04:00:00-05:00'))
    // Taken as January, it would leave out January's shows and so cancel them
    expect(await new LizardLoungeScraper().scrape()).toMatchObject({ success: false, events: [] })
  })

  it('does not take shows on the calendar with no details for shows taken down', async () => {
    const whole = page('2026-12', [nye, kabir])
    pages[`${SITE}/calendar/`] = whole.replace(/"@type":"Event","name":"Kabir/, '"@type":"Other","name":"Kabir')
    const result = await new LizardLoungeScraper().scrape()
    expect(result.events).toHaveLength(1)
    expect(result.failedUrls).toEqual([`${SITE}/event/kabir/`])

    pages[`${SITE}/calendar/`] = whole.replaceAll('"@type":"Event"', '"@type":"Other"')
    expect(await new LizardLoungeScraper().scrape()).toMatchObject({ success: false, events: [] })
  })

  it('keeps the other months when none of the shows in one has its details', async () => {
    pages[month('2027-01')] = page('2027-01', [poetry]).replace('"@type":"Event"', '"@type":"Other"')
    const result = await new LizardLoungeScraper().scrape()
    expect(result).toMatchObject({ success: true, failedUrls: [`${SITE}/event/poetry/`] })
    expect(result.events).toHaveLength(2)
  })

  it.each([
    ['$12.00', '$12'],
    ['Free', 'Free'],
    ['Free - $20.00', 'Free - $20'],
    ['Free with RSVP before 9', 'Free'],
    ['15', '$15'],
    ['$1,000.00', '$1000'],
    ['At the door', undefined],
  ])('reads the price %s', async (price, expected) => {
    pages[`${SITE}/calendar/`] = page('2026-12', [{ ...nye, price }])
    expect((await new LizardLoungeScraper().scrape()).events[0]!.coverCharge).toBe(expected)
  })

  it('does not count a dark night with no details as unread', async () => {
    pages[`${SITE}/calendar/`] = page('2026-12', [nye, { id: 5, name: 'No Event Tonight', slug: 'dark', start: '2026-12-29T19:00:00-05:00' }])
      .replace('"@type":"Event","name":"No Event', '"@type":"Other","name":"No Event')
    expect(await new LizardLoungeScraper().scrape()).toMatchObject({ success: true, failedUrls: [], events: [{ title: 'Ward Hayden & The Outliers NYE' }] })
  })

  it('leaves out dark nights and cancelled shows', async () => {
    pages[`${SITE}/calendar/`] = page('2026-12', [
      nye,
      { id: 5, name: 'No Events Tonight', slug: 'dark', start: '2026-12-29T19:00:00-05:00' },
      { id: 6, name: 'Off', slug: 'off', start: '2026-12-30T19:00:00-05:00', status: 'EventCancelled' },
    ])
    expect((await new LizardLoungeScraper().scrape()).events.map(e => e.title)).toEqual(['Ward Hayden & The Outliers NYE'])
  })
})
