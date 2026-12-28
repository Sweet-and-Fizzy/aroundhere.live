import { describe, expect, it } from 'vitest'
import { parseTockifyPage, readTockify, type TockifyOptions } from '../platforms/tockify'
import { midwayCafeConfig } from '../venues/midway-cafe'
import { squareRootConfig } from '../venues/square-root'

const options: TockifyOptions = {
  calendar: 'room',
  timezone: 'America/New_York',
  idPrefix: 'room',
  now: new Date('2026-12-28T17:00:00Z'),
  until: new Date('2027-06-26T17:00:00Z'),
}

interface Item { uid?: string; title?: string; at?: string; to?: string; text?: string; allDay?: boolean; status?: string; button?: [string, string] }
const item = ({ uid = '1', title = 'A Band', at = '2027-01-09T00:30:00Z', to = at, text = '', allDay = false, status = 'scheduled', button }: Item = {}) => ({
  eid: { uid, tid: Date.parse(at) },
  when: { start: { millis: Date.parse(at) }, end: { millis: Date.parse(to) }, allDay },
  content: { summary: { text: title }, description: { text: text.replace(/\n/g, ' ') }, previewText: text, customButtonText: button?.[0], customButtonLink: button?.[1] },
  status: { name: status },
})
const page = (items: unknown[], { hasNext = false, view = 'agenda', ld = [] as unknown[] } = {}) => `<html><head>
  <script type="application/ld+json">${JSON.stringify(ld)}</script>
  <script type="text/javascript">window.tkf = ${JSON.stringify({ runMode: 'production', bootdata: { query: { startms: 1, upcoming: { events: [item({ uid: 'other-view' })] }, [view]: { events: items, metaData: { hasNext } } } } })};

  </script></head><body></body></html>`
const read = (one: Item, more: Partial<TockifyOptions> = {}) => parseTockifyPage(page([item(one)]), { ...options, ...more }).events

describe('a Tockify calendar page', () => {
  it('starts at the show time, not the door time the calendar gives', () => {
    const [event] = read({ uid: '2776', text: 'Doors at 7:30 pm\nShow at 8:00 pm\n21+\n$10 cover (cash only venue)' })
    expect(event).toMatchObject({
      title: 'A Band',
      startsAt: new Date('2027-01-09T01:00:00Z'),
      doorsAt: new Date('2027-01-09T00:30:00Z'),
      ageRestriction: 'TWENTY_ONE_PLUS',
      coverCharge: '$10 cover',
      yearGiven: true,
      dateIsLocal: true,
      sourceUrl: `https://tockify.com/room/detail/2776/${Date.parse('2027-01-09T00:30:00Z')}`,
      sourceEventId: 'room-tockify-2776-2027-01-08',
    })
  })

  it('keeps the calendar\'s time when the text gives no later show time', () => {
    const [event] = read({ at: '2027-01-13T01:30:00Z', text: 'Doors at 8 pm | 21+ | No Cover' })
    expect(event).toMatchObject({ startsAt: new Date('2027-01-13T01:30:00Z'), coverCharge: 'No cover' })
    expect(event!.doorsAt).toBeUndefined()
  })

  it('reads the price in each way the venue writes it', () => {
    const cover = (text: string) => read({ text })[0]!.coverCharge
    expect(cover('Doors at 8:00pm\n21+\n$15 adv / $20 day of show')).toBe('$15 adv / $20 day of show')
    expect(cover('Doors 8:00 pm - 21+ - $10 cover')).toBe('$10 cover')
    expect(cover('$10.00, Doors at 8:00 PM, 21+')).toBe('$10.00')
    expect(cover('9pm-11pm\n21+\nFree (cash only bar)')).toBe('Free')
    expect(cover('A band playing for the first time')).toBeUndefined()
  })

  it('takes all ages from the text', () => {
    expect(read({ text: 'Doors at 3 pm | All Ages | $10 cover' })[0]!.ageRestriction).toBe('ALL_AGES')
  })

  it('puts a show after midnight on its own day, and keeps an end time', () => {
    expect(read({ at: '2027-01-01T05:30:00Z', to: '2027-01-01T07:00:00Z' })[0]).toMatchObject({
      endsAt: new Date('2027-01-01T07:00:00Z'), sourceEventId: 'room-tockify-1-2027-01-01',
    })
  })

  it('takes the picture from the page and the ticket link from the button', () => {
    const at = Date.parse('2027-01-09T00:30:00Z')
    const html = page([item({ button: ['Tickets', 'https://room.test/buy/1'] })], { ld: [{ url: `https://tockify.com/room/detail/1/${at}`, image: { url: 'https://cdn.test/a.jpg' } }] })
    expect(parseTockifyPage(html, options).events[0]).toMatchObject({ imageUrl: 'https://cdn.test/a.jpg', ticketUrl: 'https://room.test/buy/1' })
    expect(read({ button: ['Menu', 'https://room.test/menu'] })[0]!.ticketUrl).toBeUndefined()
  })

  it('reads the pinboard view, and puts a title on one line', () => {
    const html = page([item({ title: 'Old Time Players\nBeer Cellar' })], { view: 'pinboard' })
    expect(parseTockifyPage(html, options).events.map(event => event.title)).toEqual(['Old Time Players / Beer Cellar'])
  })

  it('leaves out what is over, far off, called off or not an event', () => {
    expect(read({ at: '2026-12-28T16:00:00Z' })).toEqual([])
    expect(read({ at: '2027-08-01T00:00:00Z' })).toEqual([])
    expect(read({ status: 'cancelled' })).toEqual([])
    expect(read({ title: '**Closed for Private Party**' }, midwayCafeConfig)).toEqual([])
    expect(read({ title: 'Hold for Movie' }, squareRootConfig)).toEqual([])
    expect(read({ title: 'The Hold Steady' }, squareRootConfig)).toHaveLength(1)
  })

  it('says so when there is a date and no time', () => {
    expect(read({ at: '2027-01-08T05:00:00Z', allDay: true })[0]).toMatchObject({ startTimeUnknown: true, startsAt: new Date('2027-01-09T01:00:00Z') })
  })

  it('refuses a page without the calendar\'s data', () => {
    expect(() => parseTockifyPage('<html>Just a moment</html>', options)).toThrow(/calendar data/)
    expect(() => parseTockifyPage('<script>window.tkf = {"bootdata":{"query":{}}};</script>', options)).toThrow(/calendar data/)
  })
})

describe('reading a whole Tockify calendar', () => {
  const site = (pages: Record<string, string>, asked: string[] = []) => async (url: string) => {
    asked.push(url)
    if (!pages[url]) throw new Error(`HTTP 404 from ${url}`)
    return pages[url]!
  }
  const first = 'https://tockify.com/room'
  const next = `https://tockify.com/room?startms=${Date.parse('2027-01-10T01:00:00Z')}`

  it('moves on from the last event of each page and lists each event once', async () => {
    const a = item({ uid: '1' })
    const b = item({ uid: '2', at: '2027-01-10T01:00:00Z' })
    const c = item({ uid: '3', at: '2027-01-11T01:00:00Z' })
    const { events } = await readTockify(options, site({ [first]: page([a, b], { hasNext: true }), [next]: page([b, c]) }))
    expect(events.map(event => event.sourceEventId)).toEqual(['room-tockify-1-2027-01-08', 'room-tockify-2-2027-01-09', 'room-tockify-3-2027-01-10'])
  })

  it('stops at the end of the window', async () => {
    const asked: string[] = []
    await readTockify(options, site({ [first]: page([item(), item({ uid: '2', at: '2027-07-01T00:00:00Z' })], { hasNext: true }) }, asked))
    expect(asked).toEqual([first])
  })

  it('lists a show entered twice once, and keeps two sets of one show', async () => {
    const twice = page([item({ uid: '1239', title: 'Old Time Players\nBeer Cellar' }), item({ uid: '1201', title: 'Old-Time Players / Beer Cellar' })])
    expect((await readTockify(options, site({ [first]: twice }))).events.map(event => event.sourceEventId)).toEqual(['room-tockify-1201-2027-01-08'])
    const sets = page([item(), item({ at: '2027-01-09T02:30:00Z' })])
    expect((await readTockify(options, site({ [first]: sets }))).events.map(event => event.sourceEventId)).toEqual(['room-tockify-1-2027-01-08', 'room-tockify-1-2027-01-08-2130'])
  })

  it('fails rather than return part of a calendar', async () => {
    const stuck = page([item({ at: '2027-01-10T01:00:00Z' })], { hasNext: true })
    await expect(readTockify(options, site({ [first]: stuck, [next]: stuck }))).rejects.toThrow(/part of it/)
    await expect(readTockify(options, site({ [first]: stuck }))).rejects.toThrow(/404/)
    await expect(readTockify(options, site({ [first]: page([]) }))).rejects.toThrow(/no events/)
  })
})

describe('a Tockify entry with no start', () => {
  it('is reported by its page', () => {
    const unread: string[] = []
    parseTockifyPage(page([item(), { ...item({ uid: '9' }), when: {} }]), { ...options, unread })
    expect(unread).toEqual([`https://tockify.com/room/detail/9/${Date.parse('2027-01-09T00:30:00Z')}`])
  })
})
