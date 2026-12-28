import { describe, expect, it } from 'vitest'
import { parseObriensShows } from '../venues/obriens-pub'

const options = { timezone: 'America/New_York', idPrefix: 'obriens-pub', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-28T17:00:00Z') }
const show = (more: Record<string, unknown> = {}) => ({
  id: 143604,
  name: 'Ava / Kennedy  Mann &amp; Friends',
  sku: '20270120',
  permalink: 'https://obrienspubboston.com/show/ava/',
  short_description: '<p>Wednesday, January 20, 2027 7PM 18+</p>',
  prices: { price: '1497', currency_minor_unit: 2, currency_prefix: '$' },
  images: [{ src: 'https://obrienspubboston.com/wp-content/uploads/a.jpg' }],
  categories: [{ name: 'Alt/Indie' }, { name: 'Matinee' }],
  ...more,
})
const read = (more: Record<string, unknown>) => parseObriensShows([show(more)], options)[0]

describe('O\'Brien\'s Pub shows', () => {
  it('come from the shop\'s list', () => {
    expect(read({})).toMatchObject({
      title: 'Ava / Kennedy Mann & Friends',
      startsAt: new Date('2027-01-21T00:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      ageRestriction: 'EIGHTEEN_PLUS',
      coverCharge: '$14.97',
      ticketUrl: 'https://obrienspubboston.com/show/ava/',
      sourceEventId: 'obriens-pub-wc-143604',
      imageUrl: 'https://obrienspubboston.com/wp-content/uploads/a.jpg',
      genres: ['Alt/Indie'],
    })
  })

  it('take the year from the stock number when the date has none', () => {
    expect(read({ short_description: '<p>Thursday, December 31 7PM 21+</p>', sku: '20261231' })).toMatchObject({
      startsAt: new Date('2027-01-01T00:00:00Z'), yearGiven: true, ageRestriction: 'TWENTY_ONE_PLUS',
    })
    // A stock number for some other day says nothing about the year
    const event = read({ short_description: '<p>Friday, January 8th 7PM 21+</p>', sku: '2070108' })
    expect(event!.startsAt).toEqual(new Date('2027-01-09T00:00:00Z'))
    expect(event!.yearGiven).toBeUndefined()
  })

  it('do not take the day of the month for an age', () => {
    expect(read({ short_description: '<p>Monday, January 18, 2027 7PM</p>' })!.ageRestriction).toBeUndefined()
  })

  it('give both times of a day with two shows in the text', () => {
    expect(read({ short_description: '<p>Sunday, January 31, 2027<br />\nMatinee 2-6PM</p>\n<p>Night Show 7PM</p>\n<p>18+</p>' })).toMatchObject({
      startsAt: new Date('2027-01-31T19:00:00Z'),
      description: 'Sunday, January 31, 2027. Matinee 2-6PM. Night Show 7PM. 18+',
      ageRestriction: 'EIGHTEEN_PLUS',
    })
  })

  it('say when the time is not known', () => {
    expect(read({ short_description: '<p>Wednesday, January 20, 2027 21+</p>' })).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-01-21T01:00:00Z') })
  })

  it('leave out what is past, too far ahead, or not a show', () => {
    expect(parseObriensShows([
      show(),
      show({ short_description: '<p>Sunday, December 27, 2026 7PM 21+</p>' }),
      show({ short_description: '<p>Friday, December 3, 2027 7PM 21+</p>' }),
      show({ short_description: '<p>A shirt</p>' }),
    ], options)).toHaveLength(1)
  })

  it('fail when the answer is not the list expected, or may go on', () => {
    expect(() => parseObriensShows({ code: 'no_route' }, options)).toThrow('no list')
    expect(() => parseObriensShows([], options)).toThrow('could not be read')
    expect(() => parseObriensShows([show({ short_description: '' })], options)).toThrow('could not be read')
    expect(() => parseObriensShows(Array.from({ length: 100 }, () => show()), options)).toThrow('more shows')
  })
})

describe('O\'Brien\'s dates', () => {
  it('are reported when they cannot be read', () => {
    const unread: string[] = []
    parseObriensShows([show(), show({ id: 2, permalink: 'https://obrienspubboston.com/product/b/', short_description: '<p>Friday, Febuary 5</p>' })], { ...options, unread })
    expect(unread).toEqual(['https://obrienspubboston.com/product/b/'])
  })

  it('go by the weekday when the stock number has last year\'s', () => {
    expect(read({ sku: '20260115', short_description: '<p>Friday, January 15th<br>8pm</p>' })!.startsAt.toISOString()).toBe('2027-01-16T01:00:00.000Z')
  })
})
