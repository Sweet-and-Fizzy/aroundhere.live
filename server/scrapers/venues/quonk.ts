import { HttpScraper } from '../base'
import { parseAgeRestrictionFromText } from '../platforms/eventbrite'
import type { ScrapedEvent, ScraperConfig } from '../types'

/**
 * Scraper for Quonk (Quonkhampton), Northampton MA
 *
 * Quonk is an immersive theatre, social gaming, improv and cinema space, not
 * a music venue; Northampton Improv runs shows in the same room and appears
 * in the same feed.
 *
 * The site is a client-rendered app that loads its calendar from a JSON feed
 * on its own origin (a proxy to the venue's ticketing platform). The feed is
 * undocumented: it returns about three weeks of events, ignores paging
 * parameters, and keeps events for a while after they end. The prerendered
 * /calendar HTML is a stale build snapshot, so we do not read it.
 *
 * Price is not in the feed (only on each event's ticket page), so
 * coverCharge is left unset.
 */

export const quonkConfig: ScraperConfig = {
  id: 'quonk',
  name: 'Quonk',
  venueSlug: 'quonk',
  url: 'https://www.quonkhampton.com/calendar',
  enabled: true,
  schedule: '0 6,14 * * *',
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No defaultAgeRestriction - the venue states it per event, in the description
}

const FEED_URL = 'https://www.quonkhampton.com/api/wishlabs/v1/events?platform=quonk&limit=200'

interface QuonkFeedEvent {
  id?: string
  title?: string
  tagline?: string | null
  shortDescription?: string | null
  startsAt?: string
  endsAt?: string | null
  flyerUrl?: string | null
  url?: string | null
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function parseDate(value: string | null | undefined): Date | undefined {
  if (!value) return undefined
  const date = new Date(value)
  return isNaN(date.getTime()) ? undefined : date
}

/**
 * Parse the Quonk events feed. Throws when the body is not the expected
 * shape, so a changed or broken feed is reported as a scrape error instead
 * of an empty calendar. Exported for testing.
 */
export function parseQuonkFeed(body: string): ScrapedEvent[] {
  const data: unknown = JSON.parse(body)
  const list = (data as { events?: unknown } | null)?.events
  if (!Array.isArray(list)) throw new Error('Quonk feed has no events array')

  const events: ScrapedEvent[] = []
  for (const item of list as QuonkFeedEvent[]) {
    const title = item.title?.trim()
    const startsAt = parseDate(item.startsAt)
    if (!item.id || !title || !startsAt) continue

    const tagline = item.tagline?.trim()
    const summary = item.shortDescription?.trim()
    const parts: string[] = []
    if (tagline) parts.push(`<p><strong>${escapeHtml(tagline)}</strong></p>`)
    if (summary) parts.push(`<p>${escapeHtml(summary)}</p>`)

    const eventUrl = item.url || quonkConfig.url

    events.push({
      title,
      description: parts.length > 0 ? parts.join('\n') : undefined,
      startsAt,
      endsAt: parseDate(item.endsAt),
      ageRestriction: parseAgeRestrictionFromText(`${title} ${tagline ?? ''} ${summary ?? ''}`),
      ticketUrl: item.url || undefined,
      sourceUrl: eventUrl,
      sourceEventId: `quonk-${item.id}`,
      imageUrl: item.flyerUrl || undefined,
    })
  }

  return events
}

export class QuonkScraper extends HttpScraper {
  constructor() {
    super(quonkConfig)
  }

  protected override fetchUrl(): string {
    return FEED_URL
  }

  protected async parseEvents(body: string): Promise<ScrapedEvent[]> {
    const now = new Date()
    return parseQuonkFeed(body).filter(e => (e.endsAt ?? e.startsAt) >= now)
  }
}
