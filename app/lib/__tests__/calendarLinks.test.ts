import { describe, it, expect } from 'vitest'
import { calendarLinks, venueCalendarPath } from '../calendarLinks'

describe('venueCalendarPath', () => {
  it('sits beside the venue page', () => {
    expect(venueCalendarPath('iron-horse')).toBe('/venues/iron-horse/calendar.ics')
  })

  it('encodes an odd slug', () => {
    expect(venueCalendarPath('a b/c')).toBe('/venues/a%20b%2Fc/calendar.ics')
  })
})

describe('calendarLinks', () => {
  it('gives the address to copy and a link that opens the calendar app', () => {
    expect(calendarLinks('https://aroundhere.live', '/venues/iron-horse/calendar.ics')).toEqual({
      address: 'https://aroundhere.live/venues/iron-horse/calendar.ics',
      subscribe: 'webcal://aroundhere.live/venues/iron-horse/calendar.ics',
    })
  })

  it('reads the scheme whatever its case', () => {
    expect(calendarLinks('HTTPS://AroundHere.live', '/a.ics').subscribe).toBe('webcal://AroundHere.live/a.ics')
    expect(calendarLinks('Http://localhost:3000', '/a.ics').subscribe).toBe('webcal://localhost:3000/a.ics')
  })

  it('copes with a trailing slash and a local address', () => {
    expect(calendarLinks('http://localhost:3000/', '/feeds/abc/calendar.ics')).toEqual({
      address: 'http://localhost:3000/feeds/abc/calendar.ics',
      subscribe: 'webcal://localhost:3000/feeds/abc/calendar.ics',
    })
  })
})
