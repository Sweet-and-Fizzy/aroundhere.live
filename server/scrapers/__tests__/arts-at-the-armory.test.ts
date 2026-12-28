import { describe, expect, it } from 'vitest'
import { parseArmoryCalendar, parseArmoryTicketLink } from '../venues/arts-at-the-armory'

const options = { timezone: 'America/New_York', idPrefix: 'armory', now: new Date('2026-12-28T17:00:00Z'), until: new Date('2027-06-28T17:00:00Z') }
interface Item { uid?: string; title?: string; start?: string; end?: string; text?: string; cats?: string; url?: string }
const item = ({ uid = '20391', title = 'A Band', start = '20270115T200000', end = '20270115T220000', text = 'Two sets of new music.', cats = 'Music,Performance Hall', url = 'https://artsatthearmory.org/events/a-band/' }: Item = {}) => [
  'BEGIN:VEVENT', `UID:${uid}@artsatthearmory.org`, `DTSTART;TZID=America/New_York:${start}`, `DTEND;TZID=America/New_York:${end}`, 'DTSTAMP:20261009T150927Z',
  `URL:${url}`, `SUMMARY:${title}`, `DESCRIPTION:${text}`, 'ATTACH;FMTTYPE=image/jpeg:https://artsatthearmory.org/wp-content/uploads/a.webp', `CATEGORIES:${cats}`, 'END:VEVENT',
].join('\r\n')
const calendar = (...items: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...items, 'END:VCALENDAR', ''].join('\r\n')
const read = (more: Item) => parseArmoryCalendar(calendar(item(more)), options)[0]?.event

describe('the Arts at the Armory calendar', () => {
  it('gives each event, in the venue\'s own time', () => {
    expect(read({ title: 'Jazz\\, Blues & More' })).toMatchObject({
      title: 'Jazz, Blues & More',
      description: 'Two sets of new music.',
      startsAt: new Date('2027-01-16T01:00:00Z'),
      endsAt: new Date('2027-01-16T03:00:00Z'),
      yearGiven: true,
      dateIsLocal: true,
      sourceUrl: 'https://artsatthearmory.org/events/a-band/',
      sourceEventId: 'armory-em-20391',
      imageUrl: 'https://artsatthearmory.org/wp-content/uploads/a.webp',
      genres: ['Music'],
    })
  })

  it('joins folded lines, as long addresses are', () => {
    const url = 'https://artsatthearmory.org/events/market-2026-11-07-20\r\n 26-11-14/'
    expect(read({ url })!.sourceUrl).toBe('https://artsatthearmory.org/events/market-2026-11-07-2026-11-14/')
  })

  it('gives no end when the calendar repeats the start', () => {
    expect(read({ end: '20270115T200000' })!.endsAt).toBeUndefined()
  })

  it.each([
    ['Doors open at 7:00 PM\\nShow begins at 8:00 PM', '20270115T190000'],
    ['7:00pm\u00a0Doors Open |\u00a08:00pm\u00a0Stories Begin', '20270115T190000'],
    ['7:00 pm GA Doors\\n8:00 pm Show', '20270115T190000'],
    ['Doors will open at 7:00pm on Jan 15. The dance performance will begin at 8:00pm. A workshop at 1:00pm.', '20270115T190000'],
    ['Doors Open &amp; The Pre Show Experience Feat. Games: 7:00pm\\n"First Trick" (The Show Begins): 8:00PM', '20270115T190000'],
  ])('takes the show time where the calendar has the doors: %s', (text, start) => {
    expect(read({ text, start })).toMatchObject({ startsAt: new Date('2027-01-16T01:00:00Z'), doorsAt: new Date('2027-01-16T00:00:00Z') })
  })

  it('keeps the calendar\'s time when it is the show\'s', () => {
    const event = read({ text: 'Doors open at 7:00 PM\\nShow starts at 8:00 PM' })
    expect(event).toMatchObject({ startsAt: new Date('2027-01-16T01:00:00Z'), doorsAt: new Date('2027-01-16T00:00:00Z') })
    expect(read({ text: 'The show runs about 75mins. Doors at some point.' })!.doorsAt).toBeUndefined()
  })

  it('drops the button, its script and the house notes from the text', () => {
    const text = 'New songs.\\n\\nGet tickets now!\\n\\n  $(\'#getTixButton\').click(function() {\\n    fbq(\'track\'\\, {value: 0.00})\\;\\n  })\\;\\n\\nMore about them.\\nArts at the Armory serves delicious locally sourced food.'
    expect(read({ text })!.description).toBe('New songs.\n\nMore about them.')
    expect(parseArmoryCalendar(calendar(item({ text })), options)[0]!.hasTicketLink).toBe(true)
    expect(parseArmoryCalendar(calendar(item()), options)[0]!.hasTicketLink).toBe(false)
  })

  it('gives a price only from a price line', () => {
    expect(read({ text: 'Tickets: $5' })!.coverCharge).toBe('$5')
    expect(read({ text: 'HOW MUCH: $10 suggested donation (No one will be turned away)' })!.coverCharge).toBe('$10 suggested donation')
    expect(read({ text: 'This event is FREE!' })!.coverCharge).toBe('Free')
    expect(read({ text: 'They raised $500 with a free movement workshop.' })!.coverCharge).toBeUndefined()
  })

  it('leaves out past events, those too far ahead, classes and the blood drive', () => {
    expect(read({ start: '20261228T100000' })).toBeUndefined()
    expect(read({ start: '20271216T190000' })).toBeUndefined()
    expect(read({ cats: 'Cafe,Class' })).toBeUndefined()
    expect(read({ title: 'Free Movement Workshop' })).toBeUndefined()
    expect(read({ title: 'Red Cross Blood Drive' })).toBeUndefined()
  })

  it('takes the sold-out mark off the title', () => {
    expect(read({ title: '[SOLD OUT] A Band' })!.title).toBe('A Band')
  })

  it('fails when it is not a whole calendar', () => {
    expect(() => parseArmoryCalendar('<html>Not found</html>', options)).toThrow('not a calendar')
    expect(() => parseArmoryCalendar(calendar(item()).replace('END:VCALENDAR', ''), options)).toThrow('not a calendar')
    expect(() => parseArmoryCalendar(calendar(), options)).toThrow('could not be read')
    expect(() => parseArmoryCalendar(calendar(item({ start: 'soon' })), options)).toThrow('could not be read')
  })
})

describe('an Armory event page', () => {
  it('gives the ticket button\'s link', () => {
    expect(parseArmoryTicketLink('<p><a id="getTixButton" href="https://www.eventim.us/event/x?a=1&amp;b=2">Get tickets now!</a></p>')).toBe('https://www.eventim.us/event/x?a=1&b=2')
    expect(parseArmoryTicketLink('<p>No button</p>')).toBeUndefined()
  })
})

describe('an entry with no start', () => {
  it('is reported by its number', () => {
    const unread: string[] = []
    parseArmoryCalendar(calendar(item(), item({ uid: '9', start: 'soon' })), { ...options, unread })
    expect(unread).toEqual(['armory-em-9'])
  })
})
