import { describe, it, expect, vi } from 'vitest'
import { saveScrapedEvents } from '../save-events'
import type { ScrapedEvent } from '../types'

const DAY = 24 * 60 * 60 * 1000

describe('saveScrapedEvents accepted count', () => {
  it('counts events that passed validation and saved, excluding filtered and errored ones', async () => {
    const prisma = {
      event: {
        findFirst: vi.fn(async ({ where }: { where: { sourceEventId: string } }) => {
          if (where.sourceEventId === 'broken') throw new Error('db down')
          return { id: 'existing-1' }
        }),
        update: vi.fn(async () => ({})),
      },
    }

    const events: ScrapedEvent[] = [
      { title: 'Upcoming', startsAt: new Date(Date.now() + 7 * DAY), sourceUrl: 'https://example.com/ok', sourceEventId: 'ok' },
      { title: 'Long past', startsAt: new Date(Date.now() - 30 * DAY), sourceUrl: 'https://example.com/past', sourceEventId: 'past' },
      { title: 'Throws', startsAt: new Date(Date.now() + 7 * DAY), sourceUrl: 'https://example.com/broken', sourceEventId: 'broken' },
    ]

    const result = await saveScrapedEvents(
      prisma as never,
      events,
      { id: 'venue-1', regionId: 'region-1' },
      { id: 'source-1', priority: 10 }
    )

    expect(result.updated).toBe(1)
    expect(result.filtered).toBe(1)
    expect(result.accepted).toBe(1)
  })
})

describe('saveScrapedEvents and the year of a date', () => {
  const save = async (event: ScrapedEvent) => {
    const update = vi.fn(async () => ({}))
    const prisma = { event: { findFirst: vi.fn(async () => ({ id: 'existing-1' })), update } }
    const result = await saveScrapedEvents(prisma as never, [event], { id: 'venue-1', regionId: 'region-1' }, { id: 'source-1', priority: 10 })
    return { result, update }
  }

  it('saves a show eleven months away on its own date when the source gave the year', async () => {
    const startsAt = new Date(Date.now() + 340 * DAY)
    const { result, update } = await save({ title: 'Far off', startsAt, sourceUrl: 'https://example.com/far', sourceEventId: 'far', yearGiven: true })
    expect(result.accepted).toBe(1)
    const saved = JSON.stringify(update.mock.calls)
    expect(saved).toContain(startsAt.toISOString())
  })

  it('moves the same kind of date back a year when the scraper worked the year out itself, with its doors and end', async () => {
    // Last week's show, which a scraper put in next year
    const startsAt = new Date(Date.now() + 358 * DAY)
    const doorsAt = new Date(startsAt.getTime() - 60 * 60 * 1000)
    const endsAt = new Date(startsAt.getTime() + 3 * 60 * 60 * 1000)
    const { result, update } = await save({ title: 'Last week', startsAt, doorsAt, endsAt, sourceUrl: 'https://example.com/lw', sourceEventId: 'lw' })
    expect(result.accepted).toBe(1)
    const yearBack = (d: Date) => { const c = new Date(d); c.setFullYear(c.getFullYear() - 1); return c.toISOString() }
    const saved = JSON.stringify(update.mock.calls)
    expect(saved).toContain(yearBack(startsAt))
    expect(saved).not.toContain(doorsAt.toISOString())
    expect(saved).not.toContain(endsAt.toISOString())
  })

  it('treats a year-given flag that is not exactly true as not given', async () => {
    const startsAt = new Date(Date.now() + 340 * DAY)
    const { result } = await save({ title: 'Far off', startsAt, sourceUrl: 'https://example.com/far', sourceEventId: 'far', yearGiven: 'false' as unknown as boolean })
    expect(result.accepted).toBe(0)
  })
})
