import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProgressionBrewingScraper } from '../../../scrapers/venues/progression-brewing'

// The nightly run saves a venue's default age with its events. Without it a
// bar's shows were saved as all ages.

const saveScrapedEvents = vi.fn(async (..._args: unknown[]) => ({ saved: 0, updated: 1, skipped: 0, canceled: 0, accepted: 1, scrapedStarts: new Map() }))
const event = { title: 'A Band', startsAt: new Date('2027-01-15T01:00:00Z'), sourceUrl: 'https://progression.test/a' }

vi.mock('../../../utils/prisma', () => ({
  default: {
    source: {
      findMany: async () => [],
      findUnique: async () => null,
      upsert: async () => ({ id: 'source-1', name: 'Progression', priority: 10, lastEventCount: null }),
    },
    venue: {
      findMany: async () => [],
      findUnique: async () => ({ id: 'venue-1', regionId: 'region-1', name: 'Progression', region: { isPublic: false } }),
    },
    event: { findMany: async () => [], count: async () => 0 },
  },
}))
vi.mock('../../../utils/cron-auth', () => ({ verifyCronAuth: () => {} }))
vi.mock('../../../utils/scraper-run-status', () => ({
  recordScraperSuccess: async () => {},
  recordScraperFailure: async () => 1,
  shouldAlertScraperFailure: () => false,
}))
vi.mock('../../../scrapers/save-events', () => ({
  saveScrapedEvents: (...args: unknown[]) => saveScrapedEvents(...args),
  detectSuspiciousDuplicates: async () => [],
  handleSuspiciousDuplicates: async () => {},
}))
vi.mock('../../../scrapers/classify-events', () => ({ classifyPendingEvents: async () => {} }))
vi.mock('../../../scrapers/reviews/freakscene', () => ({ scrapeFreakscene: async () => ({ newReviews: 0, artistMatches: 0 }) }))
vi.mock('../../../services/agent/executor', () => ({ executeScraperCode: async () => ({ success: false }) }))
vi.mock('../../../services/notifications', () => ({
  notifyNewReviews: async () => {},
  notifyUnclassifiedEvents: async () => {},
  notifyScraperFailure: async () => {},
  sendSlackNotification: async () => {},
}))
// Only Progression, with a made-up night: the real scrapers would fetch their sites
vi.mock('../../../utils/scraper-run-plan', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../utils/scraper-run-plan')>()),
  orderForRun: <T extends { name: string }>(jobs: T[]) => jobs.filter(job => job.name === 'Progression Brewing Company'),
}))
vi.spyOn(ProgressionBrewingScraper.prototype, 'scrape').mockImplementation(async () => (
  { success: true, events: [event], errors: [], scrapedAt: new Date(), duration: 0 }
))

describe('the nightly scraper run', () => {
  beforeEach(() => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubEnv('ANTHROPIC_API_KEY', '')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('saves Progression events as 18+, the age in its own listings', async () => {
    const { default: handler } = await import('../scrapers.post')
    await (handler as unknown as (event: unknown) => Promise<unknown>)({})
    expect(saveScrapedEvents).toHaveBeenCalledTimes(1)
    expect(saveScrapedEvents.mock.calls[0]![1]).toEqual([event])
    expect(saveScrapedEvents.mock.calls[0]![4]).toBe('EIGHTEEN_PLUS')
  })
})
