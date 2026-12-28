import { TextEncoder } from 'node:util'
import { describe, expect, it } from 'vitest'
import { decodePage, parsePloughMonth, type PloughOptions } from '../venues/the-plough-and-stars'

const options: PloughOptions = {
  month: '2027-01',
  pageUrl: 'https://calendar.pub.test/events/calendar?month=1&year=2027',
  now: new Date('2026-12-28T17:00:00Z'),
  until: new Date('2027-06-28T17:00:00Z'),
}

const row = (time: string, title: string, more = '') => `
  <div class='row'><div class='flex_container'><div class='flex_item_left'>${time}</div>
  <div class='flex_item_right'><div class='event'>${title}</div>${more && `<div class='additional'>${more}</div>`}</div></div></div>`
const page = (rows: Record<number, string> = {}, month = 'January', year = '2027', prefix = '202701') => `
  <span id="month">${month}</span><span id="year">${year}</span><main>${Array.from({ length: 31 }, (_, i) => `
  <div id='${prefix}${String(i + 1).padStart(2, '0')}' class='day'><div class='entries'>${rows[i + 1] ?? ''}</div></div>`).join('')}</main>`
const read = (day: number, rows: string) => parsePloughMonth(page({ [day]: rows }), options)

describe('The Plough and Stars calendar', () => {
  it('gives each show on its night, in the pub\'s time', () => {
    const { events } = read(16, row('10p', '<a class="link" href="https://band.test">KaBeatles</a>', 'Hosted by MC Kabir') + row('4-6p', 'Mean Black Spider'))
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({
      title: 'Mean Black Spider',
      startsAt: new Date('2027-01-16T21:00:00Z'),
      endsAt: new Date('2027-01-16T23:00:00Z'),
      sourceEventId: 'the-plough-and-stars-20270116-1600-mean-black-spider',
    })
    expect(events[1]).toMatchObject({
      title: 'KaBeatles',
      description: 'Hosted by MC Kabir',
      startsAt: new Date('2027-01-17T03:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      sourceUrl: options.pageUrl,
      sourceEventId: 'the-plough-and-stars-20270116-2200-kabeatles',
    })
    expect(events[1]!.endsAt).toBeUndefined()
  })

  it('reads half hours, and a cover from the note', () => {
    expect(read(27, row('9:30p', 'Joe', 'NEW YEAR’S EVE $10 COVER')).events[0]).toMatchObject({ startsAt: new Date('2027-01-28T02:30:00Z'), coverCharge: '$10' })
  })

  it('says the time is not known when there is none', () => {
    expect(read(27, row('', 'Joe')).events[0]).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-01-28T01:00:00Z') })
  })

  it('reports a time after midnight, which could be either night, and leaves it out', () => {
    expect(read(27, row('12a', 'Late Joe'))).toEqual({ events: [], unread: ['Late Joe'] })
  })

  it('leaves out past shows and closed nights', () => {
    expect(parsePloughMonth(page({ 5: row('10p', 'Old') }), { ...options, now: new Date('2027-01-20T17:00:00Z') }).events).toEqual([])
    expect(read(5, row('10p', 'CLOSED')).events).toEqual([])
  })

  it('fails on another month or another page', () => {
    expect(() => parsePloughMonth(page({}, 'December', '2026', '202612'), options)).toThrow('not the calendar for 2027-01')
    expect(() => parsePloughMonth('<html>Be right back</html>', options)).toThrow('not the calendar')
  })

  it('reads the site\'s old encoding', () => {
    expect(decodePage(new Uint8Array([0x46, 0x61, 0x74, 0x20, 0x6e, 0x92]))).toBe('Fat n’')
    expect(decodePage(new TextEncoder().encode('Zafarán'))).toBe('Zafarán')
  })
})
