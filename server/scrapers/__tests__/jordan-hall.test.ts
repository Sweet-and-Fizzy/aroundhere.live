import { describe, expect, it } from 'vitest'
import { parseNecFeed } from '../venues/jordan-hall'

const options = { timezone: 'America/New_York', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }
const field = (label: string, value: string) => ({ label, value })
const row = (more: Record<string, unknown> = {}, fields = [field('Open to the Public', 'Yes')]) => ({
  eventID: 215, title: 'NEC Composers&#39; Series', description: 'New work by the composition faculty.', location: 'Jordan Hall',
  startDateTime: '2027-01-21T19:30:00', endDateTime: '2027-01-21T21:30:00', allDay: false, canceled: false,
  eventImage: { url: 'https://www.trumba.com/i/a.jpg' }, permaLinkUrl: 'https://nec.trumba.com/x/E215', customFields: fields, ...more,
})
const read = (...args: Parameters<typeof row>) => parseNecFeed([row(...args)], options)

describe('the New England Conservatory feed', () => {
  it('gives a Jordan Hall concert in local time', () => {
    const fields = [field('Open to the Public', 'Yes'), field('Cost', 'Free &#8211; No Ticket Required'), field('Category', 'Chamber Music, Piano'),
      field('Tickets', '<a href="https://box.test/t?a=1&amp;b=2" title="x">box.test</a>'), field('Program', 'Tchaikovsky: Souvenir of Florence')]
    const [event] = read({}, fields)
    expect(event).toMatchObject({
      title: 'NEC Composers\' Series',
      startsAt: new Date('2027-01-22T00:30:00Z'),
      endsAt: new Date('2027-01-22T02:30:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      coverCharge: 'Free – No Ticket Required',
      ticketUrl: 'https://box.test/t?a=1&b=2',
      sourceUrl: 'https://nec.trumba.com/x/E215',
      sourceEventId: 'jordan-hall-trumba-215',
      imageUrl: 'https://www.trumba.com/i/a.jpg',
      genres: ['Chamber Music', 'Piano'],
    })
    expect(event!.description).toContain('composition faculty')
    expect(event!.description).toContain('Souvenir of Florence')
  })

  it('uses daylight time in spring, and drops an end before the start', () => {
    expect(read({ startDateTime: '2027-03-18T19:30:00', endDateTime: '2027-03-18T09:30:00' })[0]).toMatchObject({ startsAt: new Date('2027-03-18T23:30:00Z'), endsAt: undefined })
  })

  it('keeps to public concerts in Jordan Hall', () => {
    const others = [row({ location: 'Eben Jordan Hall' }), row({ location: 'Williams Hall' }), row({ canceled: true }), row({}, []),
      row({ startDateTime: '2026-12-20T19:30:00' }), row({ startDateTime: '2027-09-20T19:30:00' })]
    expect(parseNecFeed([row({ eventID: 1 }), ...others], options)).toHaveLength(1)
  })

  it('takes the date off a title, and the student streaming notice off the text', () => {
    const notice = '<em><em>The live stream of this event is available to NEC Community members only. Enter the password.</em></em>'
    const [event] = read({ title: 'Scarlatti Sonatas | March 7th| 8:00 p.m.', description: notice })
    expect(event!.title).toBe('Scarlatti Sonatas')
    expect(event!.description).toBeUndefined()
    expect(read({ title: 'NEC Opera: La rondine | Night 1' })[0]!.title).toBe('NEC Opera: La rondine | Night 1')
  })

  it('gives no price for "Various"', () => {
    expect(read({}, [field('Open to the Public', 'Yes'), field('Cost', 'Various')])[0]!.coverCharge).toBeUndefined()
  })

  it('says so when no time is given', () => {
    expect(read({ allDay: true, startDateTime: '2027-01-21T00:00:00' })[0]).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-01-22T01:00:00Z') })
  })

  it('refuses a feed that is not the one it knows', () => {
    expect(() => parseNecFeed({ error: 'x' }, options)).toThrow(/not a list/)
    expect(() => parseNecFeed([], options)).toThrow(/no Jordan Hall/)
    expect(() => parseNecFeed([row({ location: 'Main Hall' })], options)).toThrow(/no Jordan Hall/)
    expect(() => parseNecFeed([row({}, [])], options)).toThrow(/open to the public/)
  })
})

describe('a concert with no start', () => {
  it('is reported by its number', () => {
    const unread: string[] = []
    parseNecFeed([row(), row({ eventID: 9, startDateTime: 'TBA' })], { ...options, unread })
    expect(unread).toEqual(['jordan-hall-trumba-9'])
  })
})
