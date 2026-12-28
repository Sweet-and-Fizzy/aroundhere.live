import { describe, expect, it } from 'vitest'
import { fetchTicketWebPages, parseTicketWebList, type TicketWebListOptions } from '../platforms/ticketweb-list'

const options: TicketWebListOptions = {
  pageUrl: 'https://club.test/upstairs/',
  timezone: 'America/New_York',
  idPrefix: 'club',
  now: new Date('2026-12-28T17:00:00Z'),
  until: new Date('2027-06-28T17:00:00Z'),
}

interface Listing { name?: string; id?: string; day?: string; date?: string; show?: string; doors?: string; age?: string; price?: string; button?: string }
const listing = ({ name = 'A Band, Another Band', id = '14429644', day = 'Fri', date = '1.8', show = 'Show: 7:00PM', doors = '', age = '18 and up', price = '$22.64', button = 'Buy Tickets' }: Listing = {}) => {
  const url = `https://www.ticketweb.com/event/a-band-tickets/${id}?pl=club&amp;REFID=x`
  return `<div class="tw-section">
    <div class="tw-event-datetime"><div class="tw-date-time date-col"><span class="tw-day-of-week">${day}</span><span class="tw-event-date">${date}</span></div></div>
    <div class="tw-image"><a href="${url}"><img class="event-img" src="https://i.ticketweb.com/i/34_Original.jpg?v=2"></a></div>
    <div class="tw-prefix">The Club presents:</div>
    <div class="tw-name"><a href="${url}">${name}</a></div>
    <div class="tw-venue-details"><span class="tw-venue-name">@ Club - Upstairs</span></div>
    <div class="tw-date-time"><span class="tw-event-time-complete"><span class="tw-event-time">${show}</span></span>
      ${doors && `<span class="tw-event-door-time-complete">(Doors: <span class="tw-event-door-time">${doors}</span> )</span>`}</div>
    <div class="tw-age-restriction">${age}</div>
    <div class="tw-info-price-buy-tix"><span class="tw-price">${price}</span><a href="${url}" class="button tw-buy-tix-btn">${button}</a></div>
  </div>`
}
const page = (items: string, pager = '') => `<div class="tw-plugin-upcoming-event-list"><div class="container">${items}</div></div>${pager}`
const read = (item: Listing, more: Partial<TicketWebListOptions> = {}) => parseTicketWebList(page(listing(item)), { ...options, ...more })

describe('a TicketWeb list on a venue\'s page', () => {
  it('gives each show, in the venue\'s own time', () => {
    expect(read({ name: 'Tom &amp; Ann,&nbsp; Ve&#039;ondre&nbsp;', doors: '6:30PM' })).toEqual([expect.objectContaining({
      title: 'Tom & Ann, Ve\'ondre',
      startsAt: new Date('2027-01-09T00:00:00Z'),
      doorsAt: new Date('2027-01-08T23:30:00Z'),
      dateIsLocal: true,
      ageRestriction: 'EIGHTEEN_PLUS',
      coverCharge: '$22.64',
      ticketUrl: 'https://www.ticketweb.com/event/a-band-tickets/14429644?pl=club&REFID=x',
      sourceUrl: 'https://club.test/upstairs/',
      sourceEventId: 'club-ticketweb-14429644',
      imageUrl: 'https://i.ticketweb.com/i/34_Original.jpg?v=2',
    })])
  })

  it('works out the year from the weekday, and does not claim the page gave it', () => {
    const [event] = read({ day: 'Thu', date: '12.31' })
    expect(event!.startsAt).toEqual(new Date('2027-01-01T00:00:00Z'))
    expect(event!.yearGiven).toBeUndefined()
    expect(read({ day: 'Fri', date: '12.31' }, { until: new Date('2028-06-01T00:00:00Z') })[0]!.startsAt).toEqual(new Date('2028-01-01T00:00:00Z'))
  })

  it('reads a leap day', () => {
    const later = { now: new Date('2027-12-28T17:00:00Z'), until: new Date('2028-06-01T00:00:00Z') }
    expect(read({ day: 'Tue', date: '2.29' }, later)[0]!.startsAt).toEqual(new Date('2028-03-01T00:00:00Z'))
  })

  it('leaves out one that has begun and one too far ahead', () => {
    expect(read({ day: 'Mon', date: '12.28', show: 'Show: 11:00AM' })).toEqual([])
    expect(read({ day: 'Wed', date: '9.8' })).toEqual([])
  })

  it('says the time is not known rather than guess it, and gives no price or age that is not there', () => {
    const [event] = read({ show: '', price: ' ', age: '' })
    expect(event).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-01-09T01:00:00Z') })
    expect(event!.coverCharge).toBeUndefined()
    expect(event!.ageRestriction).toBeUndefined()
  })

  it('leaves out a door time that cannot be right', () => {
    expect(read({ doors: '12:00AM' })[0]!.doorsAt).toBeUndefined()
    expect(read({ doors: '7:00PM' })[0]!.doorsAt).toBeUndefined()
  })

  it('names the room in the text, not the title', () => {
    const [event] = read({}, { room: 'Upstairs at the Club' })
    expect(event).toMatchObject({ title: 'A Band, Another Band', description: 'Upstairs at the Club.' })
  })

  it('marks a cancelled show as a notice', () => {
    expect(read({ button: 'Cancelled' })[0]!.title).toBe('CANCELLED - A Band, Another Band')
    expect(read({ button: 'SOLD OUT' })[0]!.title).toBe('A Band, Another Band')
  })

  it('fails when the page is not the list it expects', () => {
    expect(() => parseTicketWebList('<p>Be right back</p>', options)).toThrow('no TicketWeb list')
    expect(() => parseTicketWebList(page('<div class="tw-section">New layout</div>'), options)).toThrow('could not be read')
  })
})

describe('the pages of a list', () => {
  const next = (url: string) => `<div class="tm-paginate"><a class="page-numbers" href="${url}">2</a><a class="next page-numbers" href="${url}">Next</a></div>`

  it('are read to the last', async () => {
    const site: Record<string, string> = {
      'https://club.test/upstairs/': page(listing(), next('https://club.test/upstairs/page/2/')),
      'https://club.test/upstairs/page/2/': page(listing()),
    }
    expect(await fetchTicketWebPages('https://club.test/upstairs/', async url => site[url]!)).toHaveLength(2)
  })

  it('fail when they lead to another site or never end', async () => {
    await expect(fetchTicketWebPages('https://club.test/upstairs/', async () => page('', next('https://other.test/2/')))).rejects.toThrow('another site')
    await expect(fetchTicketWebPages('https://club.test/upstairs/', async () => page('', next('https://club.test/upstairs/page/2/')))).rejects.toThrow('more than')
  })
})

describe('a show on the list that cannot be read', () => {
  it('is reported by its number', () => {
    const unread: string[] = []
    parseTicketWebList(page(listing({}) + listing({ id: '77', date: 'soon' })), { ...options, unread })
    expect(unread).toEqual(['club-ticketweb-77'])
  })
})
