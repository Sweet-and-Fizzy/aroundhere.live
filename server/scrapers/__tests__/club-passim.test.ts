import { describe, expect, it } from 'vitest'
import { parsePassimDescription, parsePassimPage } from '../venues/club-passim'

const options = { now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }
const LINK = 'https://www.passim.org/live-music/events/'
const TICKET = 'https://passim.my.salesforce-sites.com/ticket/#/instances/'

interface Show { title?: string; detail?: string; start?: string; showtime?: string; path?: string; ticket?: string; label?: string; cats?: string }
const show = ({ title = 'A Singer', detail = '', start = '2027-01-08T20:00', showtime = '8PM', path = 'a-singer/', ticket = `${TICKET}aa1`, label = 'Tickets', cats = 'Folk,The Folk Collective' }: Show = {}) =>
  `{title: "${title}",postID: "7",${detail && `detail: "${detail}",`}imageurl: "https://www.passim.org/a-360x380.jpg",start: "${start}:00+0000",year: "2027",month: "01",date: "${start.slice(0, 10)}",link: "${LINK}${path}",showtime: "${showtime}",categories: "${cats}",ticketButton: '<a href="${ticket}" class="tickets " target="_blank">${label}</a>'}`
const more = (fields: Record<string, unknown> = {}) => ({
  permalink: `${LINK}a-singer/`, month_date: 'Jan 8th', show_string: '8PM', doors_open_string: '7PM', cost: 35, cost_member: ' / Members $33',
  venue: 'a0T6A000000zOSEUA2', image: 'https://www.passim.org/a.jpg', content: '', ...fields,
})
const page = (shows: string[], later: unknown[] = [], first = '') => `
  <ul class="events">${first}</ul><script>var remEvents = ${JSON.stringify(Object.fromEntries(later.map((item, i) => [i, item])))};</script>
  <script>jQuery('#calendar-0').fullCalendar({ events: [ ${shows.join(',')}, ], x: 1 }); jQuery('#calendar-1').fullCalendar({ events: [ ${shows.join(',')} ], x: 1 });</script>`
const read = (item: Show, later: unknown[] = []) => parsePassimPage(page([show(item)], later), options)

describe('Club Passim calendar', () => {
  it('gives each show once, with its price and doors', () => {
    const events = read({ title: 'Don &#038; Julie', detail: 'Ivy Boy opens' }, [more()])
    expect(events).toEqual([expect.objectContaining({
      title: 'Don & Julie',
      description: '<p>Ivy Boy opens</p>',
      // The page marks its own clock times as UTC
      startsAt: new Date('2027-01-09T01:00:00Z'),
      doorsAt: new Date('2027-01-09T00:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      coverCharge: '$35 / Members $33',
      ticketUrl: `${TICKET}aa1`,
      genres: ['Folk'],
      imageUrl: 'https://www.passim.org/a.jpg',
      sourceUrl: `${LINK}a-singer/`,
      sourceEventId: 'club-passim-aa1',
    })])
  })

  it('takes the price and doors of the first shows from the list', () => {
    const first = `<li><a href="${LINK}a-singer/" class="date"><em>Friday</em> Jan 8th</a><a class="doors"><em>Doors</em> 7PM</a><a class="doors"><em>Show</em> 8PM</a><a class="cost">$20 / Members $18</a></li>`
    expect(parsePassimPage(page([show()], [], first), options)[0]).toMatchObject({ coverCharge: '$20 / Members $18', doorsAt: new Date('2027-01-09T00:00:00Z'), imageUrl: 'https://www.passim.org/a-360x380.jpg' })
  })

  it('does not call a show free because the price is missing', () => {
    expect(read({}, [more({ cost: '0', cost_member: '' })])[0]!.coverCharge).toBeUndefined()
    const [free] = read({ label: 'Free', ticket: `${LINK}a-singer/` })
    expect(free).toMatchObject({ coverCharge: 'Free', sourceEventId: 'club-passim-7-2027-01-08T20:00' })
    expect(free!.ticketUrl).toBeUndefined()
  })

  it('leaves out closed nights, and shows Passim puts on elsewhere', () => {
    expect(read({ title: 'club closed' })).toEqual([])
    expect(read({}, [more({ venue: 'other' })])).toEqual([])
    expect(read({}, [more({ venue: '' })])).toEqual([])
    expect(read({ ticket: 'https://www.ticketmaster.com/event/01' })).toEqual([])
  })

  it('names the part of a festival', () => {
    expect(read({ title: 'Boston Celtic Music Festival', detail: 'Roots &amp; Branches' })[0]).toMatchObject({ title: 'Boston Celtic Music Festival: Roots & Branches', description: undefined })
  })

  it('fails when the calendar is not there or part of it cannot be read', () => {
    expect(() => parsePassimPage('<p>Be right back</p>', options)).toThrow('no calendar')
    expect(() => parsePassimPage(page([show(), '{title: "New layout"}']), options)).toThrow('could not be read')
  })

  it('leaves out the notes on fees and sale dates that open most listings', () => {
    const notes = '<p>Tickets will be on sale to the public 12/3 at noon.</p><p>All tickets have a $3 processing fee and a $2 preservation fee.</p>'
    expect(read({}, [more({ content: notes })])[0]!.description).toBeUndefined()
    expect(parsePassimDescription(`<div class="entry-content"><h2>A Singer</h2>${notes}<p>Songs of home.</p></div>`)).toBe('<p>Songs of home.</p>')
  })

  it('takes the text of an event page without its players and repeated title', () => {
    const html = `<div class="entry-content"><h2 class="entry-title">A Singer</h2><ul class="categories"><li>Folk</li></ul><p>Songs of home.</p>
      <div class="artist"><div class="artist-content"><h2>A Singer</h2><p>Born in Maine.</p><p><iframe src="x"></iframe></p></div><div class="artist-sidebar">PC: Someone</div></div></div>`
    const text = parsePassimDescription(html)
    expect(text).toBe('<p>Songs of home.</p><h2>A Singer</h2><p>Born in Maine.</p>')
    expect(() => parsePassimDescription('<p>Not found</p>')).toThrow('no event text')
  })
})
