import { describe, expect, it } from 'vitest'
import { parseCrystalDescription, parseCrystalList } from '../venues/crystal-ballroom'

const options = { now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }

interface Listing { id?: number; title?: string; date?: string; show?: string; doors?: string; age?: string; ticket?: string }
const listing = ({ id = 1, title = 'A Band', date = 'Sat, Jan 9, 2027', show = '9:00 pm', doors = '8:00 pm', age = '21+', ticket = 'https://www.ticketmaster.com/event/01' }: Listing = {}) => `
  <article id="event-${id}" class="event-grid-item"><img src="data:x" data-src="https://www.room.test/a.png">
  <h2 class="entry-title"><a href="https://www.room.test/events/a-band/">${title}</a></h2>
  <div class="event-meta"><span><i class="far fa-calendar"></i> ${date} </span>
  <span><i class="far fa-clock"></i> Show ${show} <span class="meta-divider"></span> Doors ${doors} </span>
  <span>${age && `<i class="fas fa-user"></i> ${age}`} <span class="meta-divider"></span><span><i class="fas fa-ticket-alt"></i> Standing room only</span></span></div>
  <div class="event-link"><a href="https://www.room.test/events/a-band/" class="button">Details</a>${ticket && `<a href="${ticket}" class="button">Purchase Tickets</a>`}</div></article>`
const page = (...items: string[]) => `<div id="event-listings">${items.join('')}</div>`
const read = (item: Listing) => parseCrystalList(page(listing(item)), options).events

describe('Crystal Ballroom events page', () => {
  it('gives each show', () => {
    expect(read({ title: 'Kings &amp; Queens' })).toEqual([expect.objectContaining({
      title: 'Kings & Queens',
      startsAt: new Date('2027-01-10T02:00:00Z'),
      doorsAt: new Date('2027-01-10T01:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      ageRestriction: 'TWENTY_ONE_PLUS',
      ticketUrl: 'https://www.ticketmaster.com/event/01',
      imageUrl: 'https://www.room.test/a.png',
      sourceUrl: 'https://www.room.test/events/a-band/',
      sourceEventId: 'crystal-ballroom-1',
    })])
  })

  it('does not take the date for an age', () => {
    expect(read({ date: 'Thu, Jan 21, 2027', age: '' })[0]!.ageRestriction).toBeUndefined()
    expect(read({ age: 'All Ages' })[0]!.ageRestriction).toBe('ALL_AGES')
  })

  it('says the time is not known when only labels are given', () => {
    const [event] = read({ date: 'Fri, Mar 19, 2027', show: '', doors: '', ticket: '' })
    expect(event).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-03-20T00:00:00Z') })
    expect(event!.doorsAt).toBeUndefined()
    expect(event!.ticketUrl).toBeUndefined()
  })

  it('leaves out festival passes, past shows and those too far ahead', () => {
    expect(read({ title: 'BCMFest: FULL FESTIVAL PASS' })).toEqual([])
    expect(read({ date: 'Sun, Dec 27, 2026' })).toEqual([])
    expect(read({ date: 'Fri, Jul 23, 2027' })).toEqual([])
  })

  it('reports a listing it cannot read, and fails when it can read none', () => {
    expect(parseCrystalList(page(listing(), listing({ id: 2, date: 'TBA' })), options)).toMatchObject({ events: [{}], unread: ['crystal-ballroom-2', 'https://www.room.test/events/a-band/'] })
    expect(() => read({ date: 'TBA' })).toThrow('could not be read')
    expect(() => parseCrystalList('<p>Be right back</p>', options)).toThrow('no events list')
  })

  it('takes the text of an event page without the list of performers', () => {
    const html = '<div class="entry-content"><div class="event-content"><p>A night of glitter.</p><div class="performers"><h2>Performers</h2></div></div></div>'
    expect(parseCrystalDescription(html)).toBe('<p>A night of glitter.</p>')
    expect(parseCrystalDescription('<div class="entry-content"><div class="event-content"> <p>&nbsp;</p></div></div>')).toBeUndefined()
    expect(() => parseCrystalDescription('<p>Not found</p>')).toThrow('no event text')
  })
})
