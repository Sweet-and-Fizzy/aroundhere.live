import { afterEach, describe, expect, it, vi } from 'vitest'
import { listedDate, type ReadOptions } from '../platforms/list-scraper'
import { politeFetchText } from '../utils/polite-fetch'
import { LunaticoScraper, parseLunatico } from '../venues/lunatico'
import { parseShrine, ShrineScraper } from '../venues/shrine'
import { parseOrnithology } from '../venues/ornithology'

vi.mock('../utils/polite-fetch', () => ({ politeFetchText: vi.fn() }))

const options = (unread: string[] = []): ReadOptions => ({ pageUrl: 'https://venue.example/shows', idPrefix: 'v', timezone: 'America/New_York', now: new Date('2026-12-29T17:00:00Z'), until: new Date('2027-10-01T00:00:00Z'), unread })
const at = (iso: string) => new Date(iso)

describe('LunÀtico', () => {
  const notes = '<p><strong>***TWO SETS: 9PM &amp; 10:15PM***<br>***$10 (CASH) SUGGESTED DONATION***<br>***LUNATICO HAS A FULL DINNER AND COCKTAIL MENU SO COME EARLY TO EAT!***</strong></p>'
  const item = ({ title = 'Organ Monk Trio  ', date = 'January 2, 2027', path = '/calendar/2024/4/16/organ-monk-x1', time = '<span class="event-time-12hr">9:00\u202fPM &ndash; 11:30\u202fPM</span><span class="event-time-24hr">21:00 &ndash; 23:30</span>', text = `${notes}<p>Greg Lewis on the B3 organ.<br>Drums and guitar.</p>` } = {}) => `
<div class="summary-item summary-item-record-type-event"><a class="summary-thumbnail-container" href="${path}"><img class="summary-thumbnail-image" data-image="https://images.squarespace-cdn.com/one.jpg"></a>
<time class="summary-metadata-item summary-metadata-item--date">${date}</time>${time}<div class="summary-title"><a class="summary-title-link" href="${path}">${title}</a></div>
<time class="summary-metadata-item summary-metadata-item--date">${date}</time>${time}<div class="summary-excerpt">${text}</div></div>`

  it('reads a show, leaving the house notes out of its text', () => {
    const [show] = parseLunatico(item(), options())
    expect(show).toMatchObject({ title: 'Organ Monk Trio', startsAt: at('2027-01-03T02:00:00Z'), endsAt: at('2027-01-03T04:30:00Z'), yearGiven: true, coverCharge: '$10 suggested donation', sourceUrl: 'https://venue.example/calendar/2024/4/16/organ-monk-x1', sourceEventId: 'v-sq-calendar/2024/4/16/organ-monk-x1', imageUrl: 'https://images.squarespace-cdn.com/one.jpg' })
    expect(show!.description).toContain('Two sets: 9PM &amp; 10:15PM')
    expect(show!.description).toContain('Greg Lewis on the B3 organ.<br>')
    expect(show!.description).not.toMatch(/\*\*|dinner|donation/i)
  })

  it('takes the time from the second list when the first shows none', () => {
    const shows = parseLunatico(item({ time: '' }) + item(), options())
    expect(shows).toHaveLength(1)
    expect(shows[0]!.startsAt).toEqual(at('2027-01-03T02:00:00Z'))
  })

  it('reports a show with no time anywhere', () => {
    const unread: string[] = []
    expect(parseLunatico(item() + item({ time: '', path: '/calendar/other' }), options(unread))).toHaveLength(1)
    expect(unread).toEqual(['https://venue.example/calendar/other'])
  })

  it('leaves out nights it is closed, and gives no price for a sold out show', () => {
    const shows = parseLunatico(item({ title: 'closed for new year\'s day', path: '/calendar/c' }) + item({ text: '<p>***Tickets for our New Year\u2019s Eve shows are SOLD OUT***</p>' }), options())
    expect(shows.map(show => show.title)).toEqual(['Organ Monk Trio'])
    expect(shows[0]!.coverCharge).toBeUndefined()
    expect(shows[0]!.description).toContain('SOLD OUT')
  })

  it('keeps notes that say something about this show', () => {
    const read = (text: string) => parseLunatico(item({ text: `<p>${text}</p>` }), options())[0]!
    expect(read('***$75 TICKETS INCLUDE THREE COURSE DINNER***').description).toContain('$75 TICKETS INCLUDE')
    expect(read('***EARLY SHOW! NO DINNER SERVICE TONIGHT***').description).toContain('NO DINNER SERVICE')
    expect(read('***SUGGESTED DONATION: $15***').coverCharge).toBe('$15 suggested donation')
    expect(read('***$10-$20 SUGGESTED DONATION***').coverCharge).toBe('$10-$20 suggested donation')
    expect(read('***$12.50 SUGGESTED DONATION***').coverCharge).toBe('$12.50 suggested donation')
    expect(read('***SUGGESTED DONATION AT THE DOOR***').description).toContain('SUGGESTED DONATION AT THE DOOR')
    expect(read('***$10 SUGGESTED DONATION. $25 FOOD MINIMUM***').description).toContain('$25 FOOD MINIMUM')
    expect(read('***NO SUGGESTED DONATION TONIGHT: $25 TICKETS***')).toMatchObject({ coverCharge: undefined, description: '<p>NO SUGGESTED DONATION TONIGHT: $25 TICKETS</p>' })
    expect(read('***TWO SETS***The band met over dinner in Paris.***$10 SUGGESTED DONATION***').description).toBe('<p>Two setsThe band met over dinner in Paris.</p>')
  })

  it.each([['Private Event', 0], ['LunÀtico closed tonight', 0], ['Closed Thanksgiving', 0], ['The Closed Doors Trio', 1]])('knows whether "%s" is a show', (title, count) => {
    expect(parseLunatico(item({ title }), options())).toHaveLength(count)
  })

  it('fails when there are no shows', () => {
    expect(() => parseLunatico('<h1>live music</h1>', options())).toThrow()
  })
})

describe('Shrine', () => {
  const show = (n: number, title: string, text = 'A four-piece band.\n\nFrom Harlem.', image = 'images/2026/12/33920.jpg') => `
<p><a href="#" onclick="return popCal(${n});" id="t${n}">${title}</a></p><div class="hid" id="g${n}">${image}</div><div class="hid" id="u${n}">www.band.example</div><div class="hid" id="x${n}">${text}</div>`
  const day = (name: string, shows: string) => `<td><span class="dy">${name}</span><p />${shows}</td>`
  const page = (cells: string) => `<table><tr class="rev"><td>SUN</td></tr><tr>${cells}</tr></table>`
  const one = (title: string) => parseShrine(page(day('January 2', show(1, title))), options())[0]!

  it('reads a show', () => {
    expect(parseShrine(page(day('December 29', show(3, '8pm-9pm - J Stew Groove - Jazz Funk '))), options())).toEqual([{
      title: 'J Stew Groove - Jazz Funk', description: 'A four-piece band.<br>\nFrom Harlem.', startsAt: at('2026-12-30T01:00:00Z'), endsAt: at('2026-12-30T02:00:00Z'),
      sourceUrl: 'https://venue.example/shows#2026-12-29', sourceEventId: 'v-2026-12-29-j-stew-groove-jazz-funk', imageUrl: 'https://venue.example/images/2026/12/33920.jpg',
    }])
  })

  it('works out morning or evening when only the end says', () => {
    expect(one('7-8pm: Killdeer Band')).toMatchObject({ title: 'Killdeer Band', startsAt: at('2027-01-03T00:00:00Z'), endsAt: at('2027-01-03T01:00:00Z') })
    expect(one('10-12am: LIC Groove')).toMatchObject({ title: 'LIC Groove', startsAt: at('2027-01-03T03:00:00Z'), endsAt: at('2027-01-03T05:00:00Z') })
    expect(one('12pm-5pm: Day of Service')).toMatchObject({ startsAt: at('2027-01-02T17:00:00Z'), endsAt: at('2027-01-02T22:00:00Z') })
    expect(one('8pm-10pm Secret Handshake- Blues')).toMatchObject({ title: 'Secret Handshake- Blues' })
  })

  it('keeps a midnight set on the night it is listed under', () => {
    expect(one('12am-3:45am: Dj Birane - Afro Fusion')).toMatchObject({ title: 'Dj Birane - Afro Fusion', startsAt: at('2027-01-03T04:59:00Z'), endsAt: at('2027-01-03T08:45:00Z') })
    expect(one('12am: DJ Awesome')).toMatchObject({ startsAt: at('2027-01-03T04:59:00Z'), endsAt: undefined })
    expect(one('1am-3am: DJ Late')).toMatchObject({ startsAt: at('2027-01-03T06:00:00Z'), endsAt: at('2027-01-03T08:00:00Z') })
  })

  it('leaves out the restaurant\'s happy hour, and reports a show with no time', () => {
    const unread: string[] = []
    const shows = parseShrine(page(day('January 2', show(1, 'Yatenga French Bistro & Bar Happy Hour 4pm-8pm') + show(2, 'Big Band') + show(4, '9pm: Real Show'))), options(unread))
    expect(shows.map(event => event.title)).toEqual(['Real Show'])
    expect(unread).toEqual(['https://venue.example/shows#2027-01-02'])
  })

  it('reads the ways a time gets typed', () => {
    const early = { title: 'Steven Blane', startsAt: at('2027-01-03T01:00:00Z'), endsAt: at('2027-01-03T02:00:00Z') }
    for (const typed of ['8pm-9pm-Steven Blane', '8pm-9pm:Steven Blane', '8PM–9PM — Steven Blane', '8pm to 9pm - Steven Blane', '8.00pm-9.00pm: Steven Blane']) expect(one(typed)).toMatchObject(early)
    expect(one('9pm: 80s Night')).toMatchObject({ title: '80s Night', endsAt: undefined })
  })

  it.each(['8-9: Band', '8pm-close: Band', '8pm - 9 - Band', '8pm & 10pm: Band', 'Band 8pm-9pm', '10-12pm: Band', '12pm: DJ Awesome', '12pm-3:45am: DJ Alino', '8pm-9:30 - Band', '8pm-9 Band'])('leaves the night\'s saved shows alone when it can not be sure of a time: %s', (typed) => {
    const unread: string[] = []
    expect(parseShrine(page(day('January 2', show(1, typed) + show(2, '9pm: Real Show'))), options(unread)).map(event => event.sourceUrl)).toEqual(['https://venue.example/shows#2027-01-02'])
    expect(unread).toEqual(['https://venue.example/shows#2027-01-02'])
  })

  it('keeps names that look a little like times', () => {
    for (const name of ['Late Night Jam', 'Close Encounters', 'To Be Announced', '3 Doors Down', '24-7 Spyz']) expect(one(`10pm: ${name}`).title).toBe(name)
    expect(one('9pm - 3 Doors Down').title).toBe('3 Doors Down')
    expect(one('8pm-9 pm - Band')).toMatchObject({ title: 'Band', endsAt: at('2027-01-03T02:00:00Z') })
  })

  it('lets a canceled show be taken down', () => {
    const unread: string[] = []
    expect(parseShrine(page(day('January 2', show(1, 'CANCELLED 8pm-9pm: Band') + show(2, '9pm: Real Show'))), options(unread))).toHaveLength(1)
    expect(unread).toEqual([])
  })

  it('keeps both sets of an act that plays twice', () => {
    const shows = parseShrine(page(day('January 2', show(1, '7pm-8pm: Sofia') + show(2, '10pm-11pm: Sofia'))), options())
    expect(shows.map(event => event.sourceEventId)).toEqual(['v-2027-01-02-sofia', 'v-2027-01-02-sofia-22:00'])
  })

  it('fails when there are no shows', () => {
    expect(() => parseShrine(page(day('January 2', '&nbsp;')), options())).toThrow()
  })
})

describe('Ornithology', () => {
  const show = ({ day = 'Sunday January 3rd', time = '06:30 PM - 08:30 PM', id = '3813379' } = {}) => `<section id="${id}"><h2>Kyoko Oyobe Trio</h2><p class="event-main-text event-day">${day}</p>
<div class="event-info-text"><div data-event-id="${id}" style="display: none"></div><p>Kyoko Oyobe (p) </p><p>Jean John (d) </p></div><p class="event-main-text event-time">${time}</p></section>`

  it('reads a show and its players', () => {
    expect(parseOrnithology(show(), options())[0]).toMatchObject({ title: 'Kyoko Oyobe Trio', description: 'Kyoko Oyobe (p)<br>\nJean John (d)', startsAt: at('2027-01-03T23:30:00Z'), endsAt: at('2027-01-04T01:30:00Z'), sourceUrl: 'https://venue.example/shows#3813379', sourceEventId: 'v-3813379' })
  })

  it('tells the dates of a repeating show apart, whichever comes first', () => {
    const repeats = (day: string) => show({ day }).replace('<div data-event-id', '<div data-is-recurring="true" data-event-id')
    expect(parseOrnithology(repeats('Sunday January 3rd') + repeats('Sunday January 10th'), options()).map(event => event.sourceEventId)).toEqual(['v-3813379-2027-01-03', 'v-3813379-2027-01-10'])
  })

  it('ends a late show the next day', () => {
    expect(parseOrnithology(show({ time: '09:00 PM - 12:00 AM' }), options())[0]).toMatchObject({ startsAt: at('2027-01-04T02:00:00Z'), endsAt: at('2027-01-04T05:00:00Z') })
  })

  it('reports a show whose date does not fit its weekday', () => {
    const unread: string[] = []
    expect(parseOrnithology(show() + show({ day: 'Monday January 3rd', id: '5' }), options(unread))).toHaveLength(1)
    expect(unread).toEqual(['https://venue.example/shows#5'])
  })

  it('fails when there are no shows', () => {
    expect(() => parseOrnithology('<h1>Events</h1>', options())).toThrow()
  })
})

it('reads tonight as tonight on New Year\'s Eve, when it is already January in UTC', () => {
  expect(listedDate('December', 31, {}, at('2027-01-01T01:00:00Z'))).toBe('2026-12-31')
})

describe('the calendars that show only what is next', () => {
  afterEach(() => vi.useRealTimers())

  it('do not take down saved shows past their end', async () => {
    vi.useFakeTimers({ now: at('2026-12-29T17:00:00Z') })
    vi.mocked(politeFetchText).mockResolvedValue('<table><td><span class="dy">January 2</span><a onclick="popCal(1)">9pm: Band</a></td></table>')
    expect((await new ShrineScraper().scrape()).listedThrough).toEqual(at('2027-01-03T02:00:00Z'))
    vi.mocked(politeFetchText).mockResolvedValue('<div class="summary-item-record-type-event"><a class="summary-title-link" href="/a">Band</a><time class="summary-metadata-item--date">January 2, 2027</time><span class="event-time-12hr">9:00 PM</span></div>')
    expect((await new LunaticoScraper().scrape()).listedThrough).toEqual(at('2027-01-03T02:00:00Z'))
  })
})
