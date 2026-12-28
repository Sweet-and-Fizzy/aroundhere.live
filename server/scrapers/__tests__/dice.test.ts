import { describe, expect, it } from 'vitest'
import { addDiceDetails, parseDiceVenue, type DiceOptions } from '../platforms/dice'

const options: DiceOptions = {
  idPrefix: 'room',
  now: new Date('2026-12-28T17:00:00Z'),
  until: new Date('2027-06-28T17:00:00Z'),
}
const show = (more: object = {}) => ({
  '@type': 'Event',
  'url': 'https://dice.fm/event/abc123',
  'name': 'Bubbles • RIP Dunes ',
  'startDate': '2027-01-02T19:00:00-05:00',
  'endDate': '2027-01-02T23:00:00-05:00',
  'eventStatus': 'https://schema.org/EventScheduled',
  'image': ['https://dice-media.imgix.net/a.jpg?rect=0'],
  'offers': { '@type': 'AggregateOffer', 'priceCurrency': 'USD', 'lowPrice': '15.00', 'highPrice': '15.00' },
  ...more,
})
const page = (events: object[] | undefined, more = false) => `<html><head>
  <script type="application/ld+json">{"@type":"Organization"}</script>
  <script type="application/ld+json">${JSON.stringify({ '@type': 'Place', 'name': 'Room', 'event': events })}</script></head>
  <body><script id="__NEXT_DATA__">{"load_more":${more}}</script></body></html>`

describe('a venue\'s page on DICE', () => {
  it('gives each show', () => {
    expect(parseDiceVenue(page([show()]), options)).toEqual({
      listedThrough: undefined,
      unread: [],
      events: [{
        title: 'Bubbles • RIP Dunes',
        startsAt: new Date('2027-01-03T00:00:00Z'),
        endsAt: new Date('2027-01-03T04:00:00Z'),
        yearGiven: true,
        dateIsLocal: true,
        coverCharge: '$15',
        ticketUrl: 'https://dice.fm/event/abc123',
        sourceUrl: 'https://dice.fm/event/abc123',
        sourceEventId: 'room-dice-abc123',
        imageUrl: 'https://dice-media.imgix.net/a.jpg?rect=0',
      }],
    })
  })

  it('reports a show it cannot read, so the saved one stays', () => {
    const broken = show({ url: 'https://dice.fm/event/def', startDate: 'soon' })
    expect(parseDiceVenue(page([show(), broken]), options)).toMatchObject({ events: [{}], unread: ['https://dice.fm/event/def'], listedThrough: undefined })
    // With no address there is no telling which saved show it is, so none is canceled
    expect(parseDiceVenue(page([show(), show({ url: undefined })]), options).listedThrough).toEqual(options.now)
  })

  it('says how far a cut-off list reaches', () => {
    const events = [show(), show({ url: 'https://dice.fm/event/later', startDate: '2027-03-07T19:00:00-05:00' })]
    expect(parseDiceVenue(page(events, true), options).listedThrough).toEqual(new Date('2027-03-08T00:00:00Z'))
  })

  it('leaves out one that has begun, one too far ahead and one that is off', () => {
    const events = [show({ startDate: '2026-12-28T11:00:00-05:00' }), show({ startDate: '2027-09-19T19:00:00-04:00' }), show({ eventStatus: 'https://schema.org/EventCancelled' })]
    expect(parseDiceVenue(page(events), options).events).toEqual([])
  })

  it.each([['0.00', '0.00', 'Free'], ['12.50', '20.00', '$12.50 - $20'], ['0.00', '10.00', 'Free - $10'], [undefined, undefined, undefined]])('gives the price %s to %s as %s', (lowPrice, highPrice, expected) => {
    expect(parseDiceVenue(page([show({ offers: { priceCurrency: 'USD', lowPrice, highPrice } })]), options).events[0]!.coverCharge).toBe(expected)
  })

  it('fails on a page it does not know, and accepts a venue with nothing on', () => {
    expect(() => parseDiceVenue('<html>Just a moment</html>', options)).toThrow('no venue')
    expect(parseDiceVenue(page([]), options).events).toEqual([])
    expect(parseDiceVenue(page(undefined), options).events).toEqual([])
  })
})

describe('a show\'s page on DICE', () => {
  const event = parseDiceVenue(page([show()]), options).events[0]!
  const details = (more: object) => addDiceDetails(event, `<script type="application/ld+json">${JSON.stringify({ '@type': 'MusicEvent', ...more })}</script>`)

  it('adds the text, without its star marks, and the age it gives', () => {
    const text = '***Bubbles & RIP Dunes!***\n\nThis is a 21+ event (Physical ID required.)'
    expect(details({ description: text })).toMatchObject({
      title: 'Bubbles • RIP Dunes',
      description: 'Bubbles & RIP Dunes!\n\nThis is a 21+ event (Physical ID required.)',
      ageRestriction: 'TWENTY_ONE_PLUS',
    })
  })

  it('gives the doors only when they open before the start', () => {
    expect(details({ doorTime: '2027-01-02T19:00:00-05:00' }).doorsAt).toBeUndefined()
    expect(details({ doorTime: '2027-01-02T18:30:00-05:00' }).doorsAt).toEqual(new Date('2027-01-02T23:30:00Z'))
  })

  it.each(['TheaterEvent', 'ComedyEvent', 'Event'])('reads a show filed as %s', (type) => {
    expect(details({ '@type': type, 'description': 'A tribute to Janet Jackson' }).description).toBe('A tribute to Janet Jackson')
  })

  it('fails when the page has no show', () => {
    expect(() => addDiceDetails(event, '<html></html>')).toThrow('no show')
  })
})

describe('a DICE page that may be cut off', () => {
  const place = (count: number) => {
    const event = Array.from({ length: count }, (_, i) => ({ '@type': 'MusicEvent', 'url': `https://dice.fm/event/abc${i}-band`, 'name': `Band ${i}`, 'startDate': new Date(Date.UTC(2027, 0, i + 1)).toISOString() }))
    return `<script type="application/ld+json">${JSON.stringify({ '@type': 'Place', event })}</script>`
  }
  const window = { idPrefix: 'room', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }

  it('is known by its length as well as by its button', () => {
    expect(parseDiceVenue(place(30), window).listedThrough).toEqual(new Date('2027-01-30T00:00:00Z'))
    expect(parseDiceVenue(place(29), window).listedThrough).toBeUndefined()
  })

  it('gives no show whose page is on another site', () => {
    expect(() => parseDiceVenue(place(2).replaceAll('https://dice.fm', 'http://169.254.169.254'), window)).toThrow(/could not be read/)
  })
})
