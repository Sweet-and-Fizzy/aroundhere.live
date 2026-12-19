import { describe, it, expect } from 'vitest'
import { saveScrapedEvents } from '../save-events'
import type { ScrapedEvent } from '../types'

const DAY = 24 * 60 * 60 * 1000
// Noon, so the date is the same day in any timezone the tests run in
const noon = (daysAhead: number) => {
  const d = new Date(Date.now() + daysAhead * DAY)
  d.setHours(12, 0, 0, 0)
  return d
}

type Row = {
  id: string
  title: string
  startsAt: Date
  sourceEventId: string | null
  sourceId: string
  venueId: string
  isCancelled: boolean
  sourceUrl: string | null
}
type Where = Record<string, unknown>

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([field, want]) => {
    const value = (row as Record<string, unknown>)[field]
    if (want === null || typeof want !== 'object' || want instanceof Date) return value === want
    const c = want as { gte?: Date; lte?: Date; in?: unknown[]; notIn?: unknown[]; not?: unknown }
    if (c.gte && !((value as Date) >= c.gte)) return false
    if (c.lte && !((value as Date) <= c.lte)) return false
    if (c.in && !c.in.includes(value)) return false
    if (c.notIn && c.notIn.includes(value)) return false
    if ('not' in c && value === c.not) return false
    return true
  })
}

/** A small stand-in for the events table that really stores rows. */
function database(seed: Array<Partial<Row> & { id: string; title: string }>) {
  const rows: Row[] = seed.map(r => ({
    startsAt: noon(7), sourceEventId: r.id, sourceId: 'source-1', venueId: 'venue-1', isCancelled: false, sourceUrl: null, ...r,
  }))
  const created: string[] = []
  const event = {
    findFirst: async ({ where }: { where: Where }) => rows.find(r => matches(r, where)) ?? null,
    findMany: async ({ where }: { where: Where }) => rows.filter(r => matches(r, where)).map(r => ({ ...r, source: { id: r.sourceId, priority: 10 } })),
    update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
      const row = rows.find(r => r.id === where.id)!
      Object.assign(row, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)))
      return row
    },
    updateMany: async ({ where, data }: { where: Where; data: Partial<Row> }) => {
      const hit = rows.filter(r => matches(r, where))
      hit.forEach(r => Object.assign(r, data))
      return { count: hit.length }
    },
    create: async ({ data }: { data: { title: string } }) => {
      created.push(data.title)
      return { id: 'new', ...data }
    },
  }
  return { prisma: { event }, row: (id: string) => rows.find(r => r.id === id)!, created }
}

const scraped = (title: string, id?: string, daysAhead = 7): ScrapedEvent => ({
  title, startsAt: noon(daysAhead), sourceUrl: 'https://example.com/calendar', ...(id ? { sourceEventId: id } : {}),
})
const save = (db: ReturnType<typeof database>, events: ScrapedEvent[]) =>
  saveScrapedEvents(db.prisma as never, events, { id: 'venue-1', regionId: 'region-1' }, { id: 'source-1', priority: 10 })

describe('closure notices in a scrape', () => {
  it('does not list a notice as an event', async () => {
    const db = database([{ id: 'open-mic', title: 'Open Mic' }])
    const result = await save(db, [scraped('Open Mic', 'open-mic'), scraped('*CLOSED*', 'closed')])
    expect(db.created).toEqual([])
    expect(result).toMatchObject({ saved: 0, updated: 1, notices: 1 })
  })

  it('takes an event down when its listing says it is cancelled', async () => {
    const db = database([{ id: 'trivia', title: 'Trivia Night' }])
    await save(db, [scraped('Trivia Night CANCELLED', 'trivia')])
    expect(db.row('trivia')).toMatchObject({ isCancelled: true, title: 'Trivia Night CANCELLED' })
  })

  it('leaves an event up when a moderator restored it after the same notice', async () => {
    const db = database([{ id: 'podcast', title: 'Cancelled: A Comedy Show' }])
    await save(db, [scraped('Cancelled: A Comedy Show', 'podcast')])
    expect(db.row('podcast').isCancelled).toBe(false)
  })

  it('puts an event back when the notice is removed from its listing', async () => {
    const db = database([{ id: 'trivia', title: 'Trivia Night CANCELLED', isCancelled: true }])
    await save(db, [scraped('Trivia Night', 'trivia')])
    expect(db.row('trivia')).toMatchObject({ isCancelled: false, title: 'Trivia Night' })
  })

  it('takes down the event a notice is about when the scraper gives no IDs', async () => {
    const db = database([{ id: 'trivia', title: 'Trivia Night' }, { id: 'open-mic', title: 'Open Mic' }])
    await save(db, [scraped('Trivia Night CANCELLED'), scraped('Open Mic', 'open-mic')])
    expect(db.row('trivia').isCancelled).toBe(true)
    expect(db.row('open-mic').isCancelled).toBe(false)
  })

  it('does not match that event again after a moderator restores it', async () => {
    const db = database([{ id: 'trivia', title: 'Trivia Night' }])
    await save(db, [scraped('Trivia Night CANCELLED')])
    db.row('trivia').isCancelled = false
    await save(db, [scraped('Trivia Night CANCELLED')])
    expect(db.row('trivia').isCancelled).toBe(false)
  })

  it('takes an event down when the notice is a prefix that title cleaning removes', async () => {
    const db = database([{ id: 'trivia', title: 'Trivia Night' }])
    await save(db, [scraped('(CANCELED) Trivia Night', 'trivia')])
    expect(db.row('trivia').isCancelled).toBe(true)
  })

  it('leaves a restored event up when the venue rewords the notice', async () => {
    const db = database([{ id: 'trivia', title: 'Trivia Night CANCELLED' }])
    await save(db, [scraped('Trivia Night CANCELLED - see you next week!', 'trivia')])
    expect(db.row('trivia').isCancelled).toBe(false)
  })

  it('reads a notice whose dash arrives as an HTML entity', async () => {
    const db = database([])
    const result = await save(db, [scraped('Thanksgiving &#8211; CLOSED', 'closed')])
    expect(db.created).toEqual([])
    expect(result.notices).toBe(1)
  })

  it('takes down the showing at the notice\'s time when a day has two', async () => {
    const evening = noon(7)
    evening.setHours(19)
    const db = database([{ id: 'matinee', title: 'The Nutcracker' }, { id: 'evening', title: 'The Nutcracker', startsAt: evening }])
    await save(db, [{ title: 'The Nutcracker - CANCELLED', startsAt: evening, sourceUrl: 'https://example.com/calendar' }])
    expect(db.row('evening').isCancelled).toBe(true)
    expect(db.row('matinee').isCancelled).toBe(false)
  })

  it('does not take down another event on the day the venue is closed', async () => {
    const db = database([{ id: 'open-mic', title: 'Open Mic' }])
    await save(db, [scraped('*CLOSED*'), scraped('CLOSED FOR CHRISTMAS DAY')])
    expect(db.row('open-mic').isCancelled).toBe(false)
  })

  it('still notices a show dropped from a calendar that is half notices', async () => {
    const db = database([{ id: 'a', title: 'Band A' }, { id: 'b', title: 'Band B' }, { id: 'gone', title: 'Dropped Show' }])
    const result = await save(db, [scraped('Band A', 'a'), scraped('Band B', 'b'), scraped('*CLOSED*', 'c1', 8), scraped('*CLOSED*', 'c2', 9)])
    expect(db.row('gone').isCancelled).toBe(true)
    expect(result.canceled).toBe(1)
  })

  it('counts a calendar of nothing but notices as a working scraper', async () => {
    const db = database([])
    const result = await save(db, [1, 2, 3, 4, 5].map(n => scraped('CLOSED FOR VACATION', `v${n}`, n + 1)))
    expect(result).toMatchObject({ notices: 5, accepted: 5, saved: 0 })
  })
})
