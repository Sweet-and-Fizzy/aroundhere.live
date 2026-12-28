import { describe, expect, it } from 'vitest'
import { parseViewcy, type ViewcyOptions } from '../platforms/viewcy'

const options: ViewcyOptions = {
  timezone: 'America/New_York',
  idPrefix: 'room',
  now: new Date('2026-12-28T17:00:00Z'),
  until: new Date('2027-06-28T17:00:00Z'),
}
const set = (starts_at: string, ends_at: string) => ({ object: 'event', starts_at, ends_at, book_url: 'https://www.viewcy.com/event/jacob_sacks' })
const course = (more: object = {}) => ({
  uuid: 'jacob_sacks',
  category_id: 360,
  name: ' JACOB SACKS - Chet Doxas ',
  featured_image: 'https://www.viewcy.com/a.png',
  description: '<div>Sets at 7:30 &amp; 9:00 PM</div><div><strong>This event is All Ages</strong></div>',
  url: 'https://www.viewcy.com/event/jacob_sacks',
  events: [set('2027-01-05T00:30:00.000Z', '2027-01-05T01:30:00.000Z')],
  tickets: [{ name: 'General Admission ', price: '27.08', currency: 'usd' }],
  ...more,
})
const read = (...courses: object[]) => parseViewcy({ data: courses, has_more: false }, options)

describe('a Viewcy calendar', () => {
  it('gives each show', () => {
    expect(read(course())).toEqual([{
      title: 'JACOB SACKS - Chet Doxas',
      description: course().description,
      startsAt: new Date('2027-01-05T00:30:00Z'),
      endsAt: new Date('2027-01-05T01:30:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      ageRestriction: 'ALL_AGES',
      coverCharge: '$27.08',
      ticketUrl: 'https://www.viewcy.com/event/jacob_sacks',
      sourceUrl: 'https://www.viewcy.com/event/jacob_sacks',
      sourceEventId: 'room-viewcy-jacob_sacks-2027-01-04',
      imageUrl: 'https://www.viewcy.com/a.png',
    }])
  })

  it('lists a night with two sets once, from the first set to the end of the last', () => {
    const events = [set('2027-01-05T02:00:00.000Z', '2027-01-05T03:00:00.000Z'), set('2027-01-05T00:30:00.000Z', '2027-01-05T01:30:00.000Z')]
    expect(read(course({ events })).map(e => [e.startsAt.toISOString(), e.endsAt!.toISOString()])).toEqual([['2027-01-05T00:30:00.000Z', '2027-01-05T03:00:00.000Z']])
  })

  it('keeps a late set with the night before, and leaves out a night that has begun', () => {
    const events = [set('2027-01-05T03:00:00.000Z', '2027-01-05T04:00:00.000Z'), set('2027-01-05T05:30:00.000Z', '2027-01-05T07:00:00.000Z')]
    expect(read(course({ events }))).toHaveLength(1)
    const between = { ...options, now: new Date('2027-01-05T04:30:00Z') }
    expect(parseViewcy({ data: [course({ events })] }, between)).toEqual([])
  })

  it('lists each date of a weekly event', () => {
    const events = [set('2027-01-07T01:00:00.000Z', '2027-01-07T04:00:00.000Z'), set('2027-01-14T01:00:00.000Z', '2027-01-14T04:00:00.000Z')]
    expect(read(course({ events })).map(e => e.sourceEventId)).toEqual(['room-viewcy-jacob_sacks-2027-01-06', 'room-viewcy-jacob_sacks-2027-01-13'])
  })

  it('leaves out classes, private lessons and what is over', () => {
    expect(read(course({ category_id: 359 }), course({ category_id: 358 }), course({ events: [set('2026-12-27T00:30:00.000Z', '2026-12-27T01:30:00.000Z')] }))).toEqual([])
  })

  it.each([
    [[{ name: 'Donate to the band (or donate later in person)', price: '22.9' }], 'Donation'],
    [[{ name: 'Free', price: '0.0' }], 'Free'],
    [[{ name: 'Day of Show Price', price: '28.0' }, { name: 'General Admission', price: '23.0' }], '$23 - $28'],
    [[], undefined],
  ])('gives the price of %j', (tickets, expected) => {
    expect(read(course({ tickets }))[0]!.coverCharge).toBe(expected)
  })

  it('fails rather than save part of a calendar', () => {
    expect(() => parseViewcy({ message: 'not found' }, options)).toThrow('no list')
    expect(() => parseViewcy({ data: [course()], has_more: true }, options)).toThrow('part')
  })
})

describe('Viewcy tickets and faults', () => {
  it('give the price when a donation is only an extra', () => {
    const tickets = [{ name: 'General Admission', price: '25.0' }, { name: 'Add a donation', price: '10.0' }]
    expect(read(course({ tickets }))[0]!.coverCharge).toBe('$25')
  })

  it('reports a show with a date it cannot read', () => {
    const unread: string[] = []
    parseViewcy({ data: [course({ events: [set('soon', '')] })], has_more: false }, { ...options, unread })
    expect(unread).toHaveLength(1)
  })

  it('still gives a show whose text is nested too deep', () => {
    expect(read(course({ description: `${'<div>'.repeat(20_000)}An evening of songs.` }))).toHaveLength(1)
  })
})
