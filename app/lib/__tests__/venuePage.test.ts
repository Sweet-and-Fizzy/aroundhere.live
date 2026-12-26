import { describe, expect, it } from 'vitest'
import { addressLine, cameFromVenues, directionsUrl, eventsHeading, homeListPath, phoneHref, venueFacts, websiteName } from '../venuePage'

describe('the line under the venue name', () => {
  it('says the kind, the town and how many it holds', () => {
    expect(venueFacts({ venueType: 'CONCERT_HALL', city: 'Northampton', capacity: 170 })).toBe('Concert hall in Northampton, holds 170')
  })

  it('writes a large capacity with a comma', () => {
    expect(venueFacts({ venueType: 'THEATER', city: 'Northampton', capacity: 1200 })).toBe('Theater in Northampton, holds 1,200')
  })

  it('leaves out what is not known', () => {
    expect(venueFacts({ venueType: 'BAR', city: 'Greenfield', capacity: null })).toBe('Bar in Greenfield')
    expect(venueFacts({ venueType: 'BAR', city: null, capacity: 80 })).toBe('Bar, holds 80')
  })

  it('calls an unsorted venue a venue', () => {
    expect(venueFacts({ venueType: 'OTHER', city: 'Amherst', capacity: null })).toBe('Venue in Amherst')
  })
})

describe('the heading over the events', () => {
  it('counts them', () => {
    expect(eventsHeading(18, 'Iron Horse')).toBe('18 events coming up at Iron Horse')
    expect(eventsHeading(1, 'Iron Horse')).toBe('1 event coming up at Iron Horse')
  })

  it('says so when there are none', () => {
    expect(eventsHeading(0, 'Iron Horse')).toBe('No events coming up at Iron Horse')
  })
})

describe('the home page filtered to the venue', () => {
  it('names the venue the way the home page reads it', () => {
    expect(homeListPath('iron-horse')).toBe('/?venues=iron-horse')
  })
})

describe('the address and the way there', () => {
  const venue = { address: '20 Center St', city: 'Northampton', state: 'MA', latitude: 42.3, longitude: -72.6 }

  it('writes the address on one line', () => {
    expect(addressLine(venue)).toBe('20 Center St, Northampton, MA')
    expect(addressLine({ address: null, city: 'Northampton', state: 'MA' })).toBe('Northampton, MA')
  })

  it('looks the address up for directions', () => {
    expect(directionsUrl(venue)).toBe('https://www.google.com/maps/dir/?api=1&destination=20%20Center%20St%2C%20Northampton%2C%20MA')
  })

  it('uses the map position when there is no street address', () => {
    expect(directionsUrl({ address: null, city: 'Northampton', state: 'MA', latitude: 42.3, longitude: -72.6 })).toBe('https://www.google.com/maps/dir/?api=1&destination=42.3%2C-72.6')
  })

  it('offers none with neither', () => {
    expect(directionsUrl({ address: null, city: 'Northampton', state: 'MA', latitude: null, longitude: null })).toBeNull()
  })
})

describe('the website and phone', () => {
  it('shows the site by its name', () => {
    expect(websiteName('https://www.iheg.com/iron-horse/')).toBe('iheg.com/iron-horse')
    expect(websiteName('http://ironhorse.org')).toBe('ironhorse.org')
  })

  it('keeps an address it cannot read', () => {
    expect(websiteName('ironhorse dot org')).toBe('ironhorse dot org')
  })

  it('dials the digits', () => {
    expect(phoneHref('(413) 555-0142')).toBe('tel:4135550142')
    expect(phoneHref('+1 413 555 0142')).toBe('tel:+14135550142')
  })
})

describe('the way back to the venues', () => {
  it('goes back when the visitor came from the venues page', () => {
    expect(cameFromVenues('/venues')).toBe(true)
    expect(cameFromVenues('/venues?x=1')).toBe(true)
  })

  it('is a plain link otherwise', () => {
    expect(cameFromVenues(null)).toBe(false)
    expect(cameFromVenues('/')).toBe(false)
    expect(cameFromVenues('/venues/iron-horse')).toBe(false)
  })
})
