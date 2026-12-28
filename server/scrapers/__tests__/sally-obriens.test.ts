import { describe, expect, it } from 'vitest'
import { parseSallyPage } from '../venues/sally-obriens'

const options = { now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-26T17:00:00Z') }
const section = (...lines: string[]) => `<section>${lines.map(line => `<p><span>${line}</span></p>`).join('')}</section>`
const page = (...sections: string[]) => `<main>${section('Here for you always except Tuesdays', 'Live Music Most Nights')}${sections.join('')}</main>`
const read = (...lines: string[]) => parseSallyPage(page(section(...lines)), options)

describe('Sally O\'Brien\'s music page', () => {
  it('gives a show, with its cover and picture', () => {
    expect(read('Saturday January 2<span>&nbsp;</span> 730pm', 'Stan Martin Band &nbsp;$10', '<img src="https://images.test/stan.jpg">').events).toEqual([expect.objectContaining({
      title: 'Stan Martin Band',
      startsAt: new Date('2027-01-03T00:30:00Z'),
      dateIsLocal: true,
      coverCharge: '$10',
      imageUrl: 'https://images.test/stan.jpg',
      sourceUrl: 'https://www.sallyobriensbar.com/music/',
      sourceEventId: 'sally-obriens-2027-01-02-1930-stan-martin-band',
    })])
  })

  it('gives both shows of a night, each with its own details', () => {
    const { events } = read('Sunday Janu<span>ary 3</span>&nbsp; 50<span>0pm</span>', 'Lonesome Steve &amp; The Fugitives', 'Free Show !', '<img src="https://images.test/1.jpg">', '... followed by ...', 'Sunday January 3 930pm', 'Dub Apocalypse', 'No cover !!')
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ title: 'Lonesome Steve & The Fugitives', startsAt: new Date('2027-01-03T22:00:00Z'), coverCharge: 'Free', imageUrl: 'https://images.test/1.jpg' })
    expect(events[1]).toMatchObject({ title: 'Dub Apocalypse', startsAt: new Date('2027-01-04T02:30:00Z'), coverCharge: 'No cover' })
    expect(events[1]!.imageUrl).toBeUndefined()
  })

  it('reads 10pm and 1030pm', () => {
    expect(read('Friday January 8 10pm', 'A').events[0]!.startsAt).toEqual(new Date('2027-01-09T03:00:00Z'))
    expect(read('Friday January 8 1030pm', 'A').events[0]!.startsAt).toEqual(new Date('2027-01-09T03:30:00Z'))
  })

  it('leaves out greetings, closed nights and past shows', () => {
    expect(read('Thursday December 31', 'Happy New Year&#39;s Eve').events).toEqual([])
    expect(read('Friday January 8 730pm', 'Closed for a private party').events).toEqual([])
    expect(read('Saturday December 26 730pm', 'Dennis Brennan Band').events).toEqual([])
  })

  it('says the time is not known when a band has none', () => {
    expect(read('Friday January 8', 'A Band').events[0]).toMatchObject({ startTimeUnknown: true, sourceEventId: 'sally-obriens-2027-01-08-a-band' })
  })

  it('reports a date with the wrong weekday instead of guessing', () => {
    expect(read('Wednesday December 13 730pm', 'Fandango')).toEqual({ events: [], unread: ['Wednesday December 13 730pm'] })
    expect(read('Friday Jan. 8th at 730pm', 'A Band')).toEqual({ events: [], unread: ['Friday Jan. 8th at 730pm'] })
  })

  it.each(['Satuday January 9 8pm', 'Sat January 9 8pm', 'January 9 8pm', 'Saturday, Jan 9 at 8'])('reports "%s" instead of adding it to the show before', (line) => {
    const { events, unread } = read('Friday January 8 730pm', 'A Band', line, 'B Band $10')
    expect(events).toEqual([expect.objectContaining({ title: 'A Band', description: undefined })])
    expect(unread).toEqual([line])
  })

  it('fails on another page', () => {
    expect(() => parseSallyPage('<main><p>Be right back</p></main>', options)).toThrow('no dated shows')
  })
})
