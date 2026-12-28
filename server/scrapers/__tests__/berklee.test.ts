import { describe, expect, it } from 'vitest'
import { berkleeCalendarUrl, parseBerkleeCalendar, readBerkleeRoom, type BerkleeOptions } from '../platforms/berklee'

const options: BerkleeOptions = {
  roomId: '1036838',
  roomName: 'Red Room at Cafe 939',
  timezone: 'America/New_York',
  idPrefix: 'room',
  now: new Date('2026-12-28T17:00:00Z'),
  until: new Date('2027-06-26T17:00:00Z'),
}

interface Row { slug?: string; title?: string; when?: string; time?: string; room?: string; extra?: string; text?: string }
const row = ({ slug = 'a-band', title = 'A Band', when = '20270123T190000/20270123T235555', time = '7 p.m. ET', room = 'Red Room at Cafe 939', extra = '', text = 'A duo of cello and saxophone from New York.' }: Row = {}) => {
  const link = `https://calendar.google.com/calendar/render?action=TEMPLATE&amp;dates=${when}&amp;ctz=America/New_York&amp;text=x&amp;details=${encodeURIComponent(`${text}\r\nEvent Details: https://www.berklee.edu/events/${slug}`)}&amp;location=${encodeURIComponent(`${room}, 939 Boylston Street`)}`
  // The page holds each row twice, for phones and for wide screens
  const half = `<div><a href="/events/${slug}"><img src="/sites/default/files/a.jpg.avif?itok=1" alt=""></a><p>Someone Presents</p>
    <a href="/events/${slug}"><h4>${title}</h4></a><div><p>${time}</p><a href="/events/performance-venues/red-room">${room}</a><p>Boston, MA</p>${extra}</div><a href="${link}">Google Calendar</a></div>`
  return `<div class="views-row">${half}${half}</div>`
}
const page = (rows: string[], next = false) => `<form id="views-exposed-form-event-calendar-page-1"></form><div class="views-infinite-scroll-content-wrapper">${rows.join('')}</div>
  ${next ? '<a href="?page=1" rel="next">View More</a>' : ''}`
const read = (one: Row) => parseBerkleeCalendar(page([row(one)]), options).events

describe('the Berklee event calendar', () => {
  it('gives each event once, in local time', () => {
    const events = read({ slug: 'katzpascale', title: 'Katz &amp; Pascale', extra: '<a href="https://www.etix.com/ticket/p/1/">Buy Tickets</a>' })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      title: 'Katz & Pascale',
      description: 'A duo of cello and saxophone from New York.',
      startsAt: new Date('2027-01-24T00:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      ticketUrl: 'https://www.etix.com/ticket/p/1/',
      sourceUrl: 'https://www.berklee.edu/events/katzpascale',
      sourceEventId: 'room-berklee-katzpascale-2027-01-23',
      imageUrl: 'https://www.berklee.edu/sites/default/files/a.jpg.avif?itok=1',
    })
    // The calendar link fills in an end time where the page has none
    expect(events[0]!.endsAt).toBeUndefined()
  })

  it('says when it is free, and when the page shows no time', () => {
    expect(read({ extra: '<p>Free Event</p>' })[0]!.coverCharge).toBe('Free')
    expect(read({ time: '', when: '20270123T000000/20270123T235959' })[0]).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-01-24T01:00:00Z') })
  })

  it('leaves out another room, and what is over', () => {
    expect(read({ room: 'David Friend Recital Hall' })).toEqual([])
    expect(read({ when: '20261220T190000/20261220T220000' })).toEqual([])
  })

  it('leaves out admissions days, student sessions and shows moved elsewhere', () => {
    expect(read({ title: 'Admissions Open House' })).toEqual([])
    expect(read({ title: 'Will Linley—Moved to Brighton Music Hall' })).toEqual([])
    expect(read({ title: 'A&amp;R Listening Session, Spring 2027' })).toEqual([])
    expect(read({ title: 'Artist Development Day, Spring 2027' })).toEqual([])
  })

  it('gives no picture when the page shows its stand-in', () => {
    const html = page([row()]).replaceAll('/sites/default/files/a.jpg.avif?itok=1', '/themes/berklee_theme/images/event-placeholder.svg')
    expect(parseBerkleeCalendar(html, options).events[0]!.imageUrl).toBeUndefined()
  })

  it('refuses a page it does not know', () => {
    expect(() => parseBerkleeCalendar('<html>Moved</html>', options)).toThrow(/calendar/)
    expect(() => parseBerkleeCalendar(page(['<div class="views-row">new layout</div>']), options)).toThrow(/could not be read/)
  })
})

describe('reading a Berklee room', () => {
  const site = (pages: Record<string, string>) => async (url: string) => {
    if (!pages[url]) throw new Error(`HTTP 404 from ${url}`)
    return pages[url]!
  }
  const url = (from: string) => berkleeCalendarUrl('1036838', from, '2027-06-26')

  it('asks for a room and dates in the form the page\'s own date picker uses, without paging', () => {
    const asked = new URL(url('2026-12-28')).searchParams
    expect(Object.fromEntries(asked)).toEqual({ 'venue[1036838]': '1036838', 'date_range[min]': '2026-12-28 00:00:00', 'date_range[max]': '2027-06-26 23:59:59' })
  })

  it('goes on from the last date listed', async () => {
    const a = row()
    const b = row({ slug: 'b', when: '20270302T190000/20270302T235555' })
    const c = row({ slug: 'c', when: '20270304T190000/20270304T235555' })
    const { events } = await readBerkleeRoom(options, site({ [url('2026-12-28')]: page([a, b], true), [url('2027-03-02')]: page([b, c]) }))
    expect(events.map(event => event.sourceEventId)).toEqual(['room-berklee-a-band-2027-01-23', 'room-berklee-b-2027-03-02', 'room-berklee-c-2027-03-04'])
  })

  it('keeps two shows of one name on one day', async () => {
    const both = page([row(), row({ when: '20270123T210000/20270123T235555', time: '9 p.m. ET' })])
    const { events } = await readBerkleeRoom(options, site({ [url('2026-12-28')]: both }))
    expect(events.map(event => event.sourceEventId)).toEqual(['room-berklee-a-band-2027-01-23', 'room-berklee-a-band-2027-01-23-2100'])
  })

  it('fails rather than return part of a calendar', async () => {
    const same = page([row()], true)
    await expect(readBerkleeRoom(options, site({ [url('2026-12-28')]: same, [url('2027-01-23')]: same }))).rejects.toThrow(/part of it/)
    await expect(readBerkleeRoom(options, site({ [url('2026-12-28')]: page([]) }))).rejects.toThrow(/no events/)
  })
})

describe('a Berklee event that moved or cannot be read', () => {
  it('is kept when it moved to this room, and left out when it moved away', () => {
    expect(read({ title: 'A Band—Moved to Red Room at Cafe 939' })).toHaveLength(1)
    expect(read({ title: 'A Band—Moved to Brighton Music Hall' })).toEqual([])
  })

  it('is reported when its date cannot be read', () => {
    const unread: string[] = []
    parseBerkleeCalendar(page([row(), row({ slug: 'b', when: 'soon' })]), { ...options, unread })
    expect(unread).toEqual(['https://www.berklee.edu/events/b'])
  })
})
