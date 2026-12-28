import { describe, expect, it } from 'vitest'
import { monkfishTitle, parseMonkfishEvent, parseMonkfishList } from '../venues/the-mad-monkfish'

const url = 'https://www.club.test/event/18-trio/'
const options = { url, listed: '1/8 A Trio', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }
const page = (when = 'January 08, 2027 07:00 PM until January 08, 2027 08:30 PM', body = '<p>Two sets.</p>') => `
  <script type="application/ld+json">{"@type": "Event", "image": {"url": "https://images.test/a.jpg?w=1"}}</script>
  <article class="article"><div class="container"><h1>1/8 A Trio</h1><p><strong>${when}</strong></p></div>
  <section class="container-md"></section><div class="container-md">${body}</div></article>`

describe('The Mad Monkfish', () => {
  it('lists the event pages and the next page', () => {
    const html = `<ul data-paginator-id="events"><li><a class="card__btn" href="/event/18-trio/"><h2 class="card__heading">1/8 A  Trio</h2></a></li></ul>
      <div class="paginator" data-paginator-next-url="/jazz-schedule/?p=2"></div>`
    expect(parseMonkfishList(html, 'https://www.club.test/jazz-schedule/')).toEqual({ cards: [{ url, title: '1/8 A Trio' }], next: 'https://www.club.test/jazz-schedule/?p=2' })
    expect(() => parseMonkfishList('<p>Be right back</p>', url)).toThrow('no events list')
  })

  it('reads an event page', () => {
    expect(parseMonkfishEvent(page(), options)).toMatchObject({
      title: 'A Trio',
      description: '<p>Two sets.</p>',
      startsAt: new Date('2027-01-09T00:00:00Z'),
      endsAt: new Date('2027-01-09T01:30:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      imageUrl: 'https://images.test/a.jpg?w=1',
      sourceUrl: url,
      sourceEventId: 'the-mad-monkfish-18-trio-2027-01-08',
    })
  })

  it('reads a set after midnight, listed under the night before', () => {
    expect(parseMonkfishEvent(page('January 09, 2027 12:00 AM until January 09, 2027 01:00 AM'), options)).toMatchObject({ startsAt: new Date('2027-01-09T05:00:00Z'), endsAt: new Date('2027-01-09T06:00:00Z') })
  })

  it('reads an end at midnight that is given on the same date', () => {
    expect(parseMonkfishEvent(page('January 08, 2027 10:00 PM until January 08, 2027 12:00 AM'), options)!.endsAt).toEqual(new Date('2027-01-09T05:00:00Z'))
  })

  it('fails when the list and the page give different dates, or there is no date', () => {
    expect(() => parseMonkfishEvent(page('February 08, 2027 07:00 PM until February 08, 2027 08:30 PM'), options)).toThrow('different dates')
    expect(() => parseMonkfishEvent(page('Soon'), options)).toThrow('no date')
  })

  it('takes the ticket link people can see, not one left behind from another show', () => {
    const body = '<p>Get tickets here:<a href="https://www.eventbrite.com/e/other-1"></a><a href="https://www.eventbrite.com/e/this-2">https://www.eventbrite.com/e/this-2</a></p>'
    const event = parseMonkfishEvent(page(undefined, body), options)!
    expect(event.ticketUrl).toBe('https://www.eventbrite.com/e/this-2')
    expect(event.description).toBeUndefined()
  })

  it('leaves the booking line out of the text', () => {
    const body = '<p>Make reservations for the Jazz Baroness Room <a href="https://www.exploretock.com/x">here</a></p><p>Two sets.</p>'
    expect(parseMonkfishEvent(page(undefined, body), options)!.description).toBe('<p>Two sets.</p>')
  })

  it('takes a price but not a minimum spend', () => {
    const cover = (text: string) => parseMonkfishEvent(page(undefined, `<p>${text}</p>`), options)!.coverCharge
    expect(cover('Music starts at 7 pm. $25 per person. Dinner purchase required.')).toBe('$25')
    expect(cover('we<strong> require a minimum spend of $25 per person</strong>')).toBeUndefined()
    expect(cover('There is no cover charge for this Sunday show.')).toBe('No cover')
  })

  it('gives nothing for a show that has begun', () => {
    expect(parseMonkfishEvent(page(), { ...options, now: new Date('2027-01-10T00:00:00Z') })).toBeUndefined()
  })

  it.each([
    ['1/7  Kenny Werner Trio 7pm  (Mad Monkfish Concert Series)', 'Kenny Werner Trio (Mad Monkfish Concert Series)'],
    ['1/2 The Midnight Hour w/Camila Quintero 12-1am', 'The Midnight Hour w/Camila Quintero'],
    ['1/17 Jazz Vocal Jam Session feat. Marie-Soleil Lambert (3pm-6pm)', 'Jazz Vocal Jam Session feat. Marie-Soleil Lambert'],
    ['12/31 Christine Fawson Quartet - New Years Eve', 'Christine Fawson Quartet - New Years Eve'],
  ])('drops the date and time from a title: %s', (given, expected) => {
    expect(monkfishTitle(given)).toBe(expected)
  })
})
