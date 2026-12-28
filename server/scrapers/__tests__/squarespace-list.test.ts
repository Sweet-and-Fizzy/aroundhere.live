import { describe, expect, it } from 'vitest'
import { parseSquarespaceList, type SquarespaceListOptions } from '../platforms/squarespace-list'
import { barBayeuxTitle } from '../venues/bar-bayeux'
import { lousTitle } from '../venues/lous'

const options: SquarespaceListOptions = {
  pageUrl: 'https://www.room.test/calendar',
  timezone: 'America/New_York',
  idPrefix: 'room',
  now: new Date('2026-12-28T17:00:00Z'),
  until: new Date('2027-06-28T17:00:00Z'),
}

interface Listing { title?: string; path?: string; when?: string; body?: string; past?: boolean; cats?: string; img?: string }
const oneDay = (date = '2027-01-08', from = '8:00 PM', to = '10:30 PM') => `
  <li class="eventlist-meta-item eventlist-meta-date"><time class="event-date" datetime="${date}">Friday</time></li>
  <li class="eventlist-meta-item eventlist-meta-time"><span class="event-time-12hr">
    <time class="event-time-12hr-start" datetime="${date}">${from}</time><time class="event-time-12hr-end" datetime="${date}">${to}</time></span>
    <span class="event-time-24hr"><time class="event-time-24hr-start" datetime="${date}">20:00</time></span></li>`
const listing = ({ title = 'A Band', path = '/calendar/a-band', when = oneDay(), body = '', past = false, cats = '', img = 'https://images.squarespace-cdn.com/a.jpg' }: Listing = {}) => `
  <article class="eventlist-event eventlist-event--${past ? 'past' : 'upcoming'}">
    <a href="${path}" class="eventlist-column-thumbnail"><img data-image="${img}" class="eventlist-thumbnail"></a>
    <div class="eventlist-cats">${cats}</div>
    <h1 class="eventlist-title"><a href="${path}" class="eventlist-title-link">${title}</a></h1>
    <ul class="eventlist-meta event-meta">${when}</ul>
    ${body}
  </article>`
const page = (...items: string[]) => `<html><body><div class="eventlist">${items.join('')}</div></body></html>`
const read = (item: Listing, more: Partial<SquarespaceListOptions> = {}) => parseSquarespaceList(page(listing(item)), { ...options, ...more })

describe('a Squarespace events page', () => {
  it('gives each upcoming event, in the venue\'s own time', () => {
    const [event, ...rest] = parseSquarespaceList(page(listing({ title: 'Hart &amp; Monder' }), listing({ past: true, path: '/calendar/old' })), options)
    expect(rest).toEqual([])
    expect(event).toMatchObject({
      title: 'Hart & Monder',
      startsAt: new Date('2027-01-09T01:00:00Z'),
      endsAt: new Date('2027-01-09T03:30:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      sourceUrl: 'https://www.room.test/calendar/a-band',
      sourceEventId: 'room-sq-calendar/a-band',
      imageUrl: 'https://images.squarespace-cdn.com/a.jpg',
    })
  })

  it('reads a show that runs past midnight', () => {
    const when = `
      <li class="eventlist-meta-date"><time class="event-date" datetime="2026-12-31">Thu</time> <time class="event-time-12hr" datetime="2026-12-31">10:00 PM</time> <time class="event-time-24hr">22:00</time></li>
      <li class="eventlist-meta-date"><time class="event-date" datetime="2027-01-01">Fri</time> <time class="event-time-12hr" datetime="2027-01-01">2:00 AM</time></li>`
    expect(read({ when })[0]).toMatchObject({ startsAt: new Date('2027-01-01T03:00:00Z'), endsAt: new Date('2027-01-01T07:00:00Z') })
  })

  it('leaves out one that has begun, one too far ahead, and one the venue does not mean as an event', () => {
    expect(read({ when: oneDay('2026-12-28', '10:00 AM', '11:00 AM') })).toEqual([])
    expect(read({ when: oneDay('2027-12-01') })).toEqual([])
    expect(read({ title: 'CLOSED for a private party' }, { skipTitle: /^closed/i })).toEqual([])
  })

  it('says the time is not known when the page gives a date alone', () => {
    const when = '<li class="eventlist-meta-date"><time class="event-date" datetime="2027-01-08">Friday</time></li>'
    expect(read({ when })[0]).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-01-09T01:00:00Z') })
  })

  it('takes the text without the page\'s styles, and the price, age and ticket link from it', () => {
    const body = `<div class="eventlist-description"><style>#block-1 { --opacity: 1 }</style><p>Two sets of new music.</p>
      <p>$15 / $10 students / 7pm doors / all ages</p><a href="https://dice.fm/event/x">Tickets</a></div>`
    const [event] = read({ body })
    expect(event!.description).toContain('Two sets of new music.')
    expect(event!.description).not.toContain('opacity')
    expect(event).toMatchObject({ coverCharge: '$15 / $10 students', ageRestriction: 'ALL_AGES', ticketUrl: 'https://dice.fm/event/x' })
  })

  it('does not take a year, a street number or a prize for an age or a price', () => {
    const [event] = read({ body: '<div class="eventlist-excerpt"><p>Formed at 21 Spring St in 2016. 18 songs in 90 minutes.</p></div>' })
    expect(event!.ageRestriction).toBeUndefined()
    expect(event!.coverCharge).toBeUndefined()
  })

  it('does not take a gift card for the price, and takes only the price from a sentence', () => {
    expect(read({ body: '<div class="eventlist-excerpt">Winner gets a $25 gift card to the shop.</div>' })[0]!.coverCharge).toBeUndefined()
    expect(read({ body: '<div class="eventlist-excerpt">The show starts at 7 PM and the cover is $10.</div>' })[0]!.coverCharge).toBe('$10')
  })

  it('gives every price in a sentence, and says when it is a donation', () => {
    expect(read({ body: '<div class="eventlist-excerpt">Tickets are $5 for members and $10 for non-members.</div>' })[0]!.coverCharge).toBe('$5 - $10')
    expect(read({ body: '<div class="eventlist-excerpt">A suggested donation of $5 is welcome at the door.</div>' })[0]!.coverCharge).toBe('$5 suggested donation')
  })

  it('takes "21+" and "no cover" as they are', () => {
    expect(read({ body: '<div class="eventlist-excerpt">No cover. One drink minimum. 21+</div>' })[0]).toMatchObject({ ageRestriction: 'TWENTY_ONE_PLUS', coverCharge: 'No cover' })
  })

  it('drops the picture letters and the age from a price', () => {
    expect(read({ body: '<div class="eventlist-excerpt">🎟️ $10 · 21+</div>' })[0]!.coverCharge).toBe('$10')
  })

  it('uses categories as genres only where the venue means them so', () => {
    const cats = '<a href="?category=Jazz">Jazz</a><a href="?category=Blues">Blues</a>'
    expect(read({ cats })[0]!.genres).toBeUndefined()
    expect(read({ cats }, { categoriesAreGenres: true })[0]!.genres).toEqual(['Jazz', 'Blues'])
  })

  it('fails when the page is not the list it expects, so saved shows are not taken down', () => {
    expect(() => parseSquarespaceList('<html><body>Be right back</body></html>', options)).toThrow('no events list')
    expect(() => parseSquarespaceList(page('<article class="eventlist-event eventlist-event--upcoming"><h1>New layout</h1></article>'), options)).toThrow('could not be read')
  })
})

describe('titles', () => {
  it.each([
    ['TUES 8-11pm Jam Session. House Band Set - Ed Cherry', 'Jam Session. House Band Set - Ed Cherry'],
    ['WED 8 & 9:30 Jerome Sabbagh Quartet w/Ben Monder', 'Jerome Sabbagh Quartet w/Ben Monder'],
    ['Sat 6-7:30 - Duet Set(s) w/Bruce Barth', 'Duet Set(s) w/Bruce Barth'],
    ['THURS - NYE Party/Session    10-2am w/Gary Versace', 'NYE Party/Session w/Gary Versace'],
    ['Sunday Best Quartet', 'Sunday Best Quartet'],
    ['Fri 13th Jam', 'Fri 13th Jam'],
  ])('at Bar Bayeux lose the day and set times: %s', (given, expected) => {
    expect(barBayeuxTitle(given)).toBe(expected)
  })

  it.each([
    ['TINSEL & TIKI — dj JOHNNY STEVENS — in the lounge', 'TINSEL & TIKI — dj JOHNNY STEVENS'],
    ['sunday brunch – Andrew sue wing – in the performance space', 'sunday brunch – Andrew sue wing'],
    ['Lost in the lounge', 'Lost in the lounge'],
  ])('at Lou\'s lose the room: %s', (given, expected) => {
    expect(lousTitle(given)).toBe(expected)
  })
})

describe('a listing with no date', () => {
  it('is reported by its page', () => {
    const unread: string[] = []
    parseSquarespaceList(page(listing(), listing({ path: '/calendar/b', when: '' })), { ...options, unread })
    expect(unread).toEqual(['https://www.room.test/calendar/b'])
  })
})
