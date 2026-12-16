import { afterEach, describe, it, expect, vi } from 'vitest'
import { SquarespaceScraper } from '../platforms/squarespace'
import type { ScrapedEvent } from '../types'

class TestScraper extends SquarespaceScraper {
  constructor() {
    super({
      id: 'test-venue',
      name: 'Test Venue',
      venueSlug: 'test-venue',
      url: 'https://example.com/events',
      enabled: true,
      category: 'VENUE',
      priority: 10,
      timezone: 'America/New_York',
    })
  }

  override async initialize() {
    const html = '<a href="/events/minka">Minka</a><a href="/events/blitzkid">Blitzkid</a>'
    this.page = { goto: async () => undefined, content: async () => html, close: async () => {} } as never
  }

  protected override async waitForContent() {}

  protected override async scrapeEventPage(url: string): Promise<ScrapedEvent> {
    if (url.endsWith('blitzkid')) throw new Error('page.goto: Timeout 30000ms exceeded.')
    return { title: 'Minka', startsAt: new Date('2027-02-14T01:00:00Z'), sourceUrl: url }
  }
}

describe('SquarespaceScraper', () => {
  afterEach(() => vi.restoreAllMocks())

  it('reports event pages that failed to load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await new TestScraper().scrape()
    expect(result.events.map(e => e.title)).toEqual(['Minka'])
    expect(result.failedUrls).toEqual(['https://example.com/events/blitzkid'])
  })
})
