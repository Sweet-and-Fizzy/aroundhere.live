import { describe, expect, it } from 'vitest'
import { dateByWeekday } from '../utils/event-date'
import { parseBurrenPage } from '../venues/the-burren'

const options = { now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }

interface Show { room?: string; time?: string; band?: string; text?: string; link?: string; img?: string }
const show = ({ room = 'THE BACK ROOM', time = '7:30pm:', band = 'A BAND', text = 'Americana', link = '', img = 'images/a band.jpg' }: Show = {}) => `
  <tr><td><table><tr><td><table><tr><td class="Room">${room}</td></tr></table></td></tr>
  <tr><td><span class="Time">${time}</span></td></tr><tr><td><span class="BAND">${band}</span></td></tr>
  <tr><td><span class="Text">${text}</span></td></tr><tr><td>${link && `<a href="${link}"><img src="images/MoreInfo.gif"></a>`}</td></tr></table></td>
  <td class="BAND"><img src="${img}"></td></tr>`
const day = (header: string, ...shows: string[]) => `<tr><td><table><tr><td><table><tr><td class="HEADER">${header}</td></tr></table></td></tr>${shows.join('')}</table></td></tr>`
const page = (...days: string[]) => `<table>${days.join('')}</table>`
const read = (item: Show, header = 'FRIDAY JANUARY 8, 2027') => parseBurrenPage(page(day(header, show(item))), options).events

describe('The Burren music page', () => {
  it('gives each show, with its room, picture and ticket page', () => {
    const link = 'https://tickets.24hourmusic.com/eventperformances.asp?evt=1'
    expect(read({ band: 'EGO &AMP; ORACLE', link })).toEqual([expect.objectContaining({
      title: 'EGO & ORACLE',
      description: 'Americana. In the Back Room.',
      startsAt: new Date('2027-01-09T00:30:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      ticketUrl: link,
      imageUrl: 'https://www.burren.com/images/a%20band.jpg',
      sourceUrl: 'https://www.burren.com/music.html',
      sourceEventId: 'the-burren-2027-01-08-back-room-1930-ego-oracle',
    })])
  })

  it('keeps shows with their own day and picture', () => {
    const { events } = parseBurrenPage(page(day('THURSDAY DECEMBER 31', show({ band: 'ONE', img: 'images/1.jpg' })), day('FRIDAY JANUARY 1, 2027', show({ band: 'TWO', img: 'images/2.jpg' }))), options)
    expect(events.map(e => [e.title, e.startsAt.toISOString(), e.imageUrl, e.yearGiven])).toEqual([
      ['ONE', '2027-01-01T00:30:00.000Z', 'https://www.burren.com/images/1.jpg', undefined],
      ['TWO', '2027-01-02T00:30:00.000Z', 'https://www.burren.com/images/2.jpg', true],
    ])
  })

  it('gives one event for each show time', () => {
    expect(read({ time: '11am, 1pm, &amp; 7pm:' }).map(e => e.startsAt.toISOString())).toEqual(['2027-01-08T16:00:00.000Z', '2027-01-08T18:00:00.000Z', '2027-01-09T00:00:00.000Z'])
    expect(read({ time: '6pm &amp; 8:30pm:' })).toHaveLength(2)
  })

  it('reads a range', () => {
    expect(read({ time: '2-5pm:' })[0]).toMatchObject({ startsAt: new Date('2027-01-08T19:00:00Z'), endsAt: new Date('2027-01-08T22:00:00Z') })
  })

  it('takes doors, and free where it says so', () => {
    expect(read({ time: '8:15pm:', text: 'FREE wedding showcase! Doors open at 7:30pm.' })[0]).toMatchObject({ coverCharge: 'Free', doorsAt: new Date('2027-01-09T00:30:00Z') })
    expect(read({ text: 'Songs of free people' })[0]!.coverCharge).toBeUndefined()
  })

  it('names a night with no band yet by what it is', () => {
    expect(read({ band: 'TBD', text: 'Cover Band' })[0]!.title).toBe('Cover Band')
    expect(read({ band: 'TBD', text: 'COLLEGE BAND THURSDAYS! College Night!' })[0]!.title).toBe('COLLEGE BAND THURSDAYS')
    expect(read({ band: 'TBD', text: '' })).toEqual([])
  })

  it('leaves out past, closed and private nights', () => {
    expect(read({}, 'SUNDAY DECEMBER 27')).toEqual([])
    expect(read({ band: 'CLOSED FOR PRIVATE EVENT' })).toEqual([])
    expect(read({ band: 'IRISH SESSION', text: 'Weekly closed session with friends' })).toHaveLength(1)
  })

  it('reports a day whose weekday and date do not agree, or a time it cannot read', () => {
    expect(parseBurrenPage(page(day('MONDAY JANUARY 8, 2027', show()), day('SATURDAY JANUARY 9, 2027', show())), options)).toMatchObject({ events: [{}], unread: ['MONDAY JANUARY 8, 2027'] })
    expect(parseBurrenPage(page(day('SATURDAY JANUARY 9, 2027', show(), show({ time: 'late' }))), options)).toMatchObject({ events: [{}], unread: ['A BAND'] })
  })

  it('fails on another page', () => {
    expect(() => parseBurrenPage('<p>Be right back</p>', options)).toThrow('no dated shows')
  })
})

describe('dateByWeekday', () => {
  const now = options.now
  it('finds the year the weekday belongs to', () => {
    expect(dateByWeekday('Thursday', 'December', 31, undefined, now)).toBe('2026-12-31')
    expect(dateByWeekday('FRIDAY', 'JANUARY', 1, undefined, now)).toBe('2027-01-01')
    expect(dateByWeekday('Friday', 'December', 25, undefined, now)).toBe('2026-12-25')
  })
  it('gives nothing when the weekday is wrong', () => {
    expect(dateByWeekday('Wednesday', 'December', 13, undefined, now)).toBeUndefined()
    expect(dateByWeekday('Monday', 'January', 8, 2027, now)).toBeUndefined()
    expect(dateByWeekday('Monday', 'February', 30, undefined, now)).toBeUndefined()
  })
})
