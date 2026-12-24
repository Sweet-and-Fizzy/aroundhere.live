// Pins existing behaviour the hold relies on: a re-scrape never writes the
// review status. saveEvent itself is unchanged.
import { describe, it, expect, vi } from 'vitest'
import { saveEvent } from '../save-events'

describe('re-scraping a listing that is held for review', () => {
  it('updates the listing without touching its review status', async () => {
    const update = vi.fn(async (_args: { data: Record<string, unknown> }) => ({}))
    const prisma = {
      event: {
        findFirst: vi.fn(async () => ({ id: 'held-1', startsAt: new Date('2099-12-25T17:00:00Z'), reviewStatus: 'FLAGGED' })),
        update,
      },
    }

    const result = await saveEvent(
      prisma as never,
      { title: 'CHRISTMAS HOURS', startsAt: new Date('2099-12-25T17:00:00Z'), sourceUrl: 'https://example.com/hours', sourceEventId: 'hours' },
      { id: 'venue-1', regionId: 'region-1' },
      { id: 'source-1', priority: 10 }
    )

    expect(result).toBe('updated')
    const data = update.mock.calls[0]![0].data
    expect(data).not.toHaveProperty('reviewStatus')
    expect(data).not.toHaveProperty('reviewedAt')
    expect(data).not.toHaveProperty('isMusic')
  })
})
