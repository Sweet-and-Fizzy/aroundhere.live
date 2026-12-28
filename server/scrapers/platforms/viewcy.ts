import { formatInTimeZone } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { statedAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { pageLines } from '../utils/page-times'
import { politeFetchJson } from '../utils/polite-fetch'
import { priceRange } from '../utils/price'

/**
 * Shared adapter for venues whose calendar is on Viewcy. Reads the public list
 * the venues' own sites read, /api/o/<organization>/courses, which gives every
 * event in one answer and needs no key.
 */

export interface ViewcyScraperConfig extends ScraperConfig {
  // The venue's name in its Viewcy addresses
  organization: string
}

export interface ViewcyOptions {
  timezone: string
  idPrefix: string
  now: Date
  // Shows after this are left out
  until: Date
  // Filled with the listings that could not be read
  unread?: string[]
}

interface ViewcyCourse {
  uuid?: string
  category_id?: number
  name?: string
  featured_image?: string
  description?: string
  url?: string
  events?: Array<{ starts_at?: string; ends_at?: string; book_url?: string }>
  tickets?: Array<{ name?: string; price?: string }>
}

// Viewcy's other kinds are private lessons (358) and classes (359)
const PERFORMANCE = 360
const WINDOW_DAYS = 180
// A set that starts by 5am belongs to the night before
const NIGHT_ENDS_MS = 5 * 60 * 60 * 1000

function findCover(tickets: ViewcyCourse['tickets'] = []): string | undefined {
  const priced = tickets.filter(ticket => !/\bdonat/i.test(ticket.name ?? ''))
  // The amount is only a suggestion, and can be given at the door
  if (tickets.length > 0 && priced.length === 0) return 'Donation'
  return priceRange(priced.map(ticket => parseFloat(ticket.price ?? '')))
}

/** The performances in a Viewcy list, one for each night. Throws on part of a list. Exported for testing. */
export function parseViewcy(body: unknown, options: ViewcyOptions): ScrapedEvent[] {
  const { data, has_more: hasMore } = (body ?? {}) as { data?: unknown; has_more?: boolean }
  if (!Array.isArray(data)) throw new Error('Viewcy gave no list of events')
  if (hasMore) throw new Error('Viewcy gave only part of the list')

  const events: ScrapedEvent[] = []
  for (const course of data as ViewcyCourse[]) {
    const title = course.name?.replace(/\s+/g, ' ').trim()
    const sourceUrl = parseUrl(course.url)?.href
    if (course.category_id !== PERFORMANCE) continue
    if (!course.uuid || !title || !sourceUrl) {
      if (sourceUrl) options.unread?.push(sourceUrl)
      continue
    }

    // Two sets in a night are two entries with a ticket each
    const nights = new Map<string, Array<{ start: Date; end: Date; bookUrl?: string }>>()
    for (const set of course.events ?? []) {
      const start = new Date(set.starts_at ?? NaN)
      if (isNaN(start.getTime())) {
        options.unread?.push(sourceUrl)
        continue
      }
      const night = formatInTimeZone(new Date(start.getTime() - NIGHT_ENDS_MS), options.timezone, 'yyyy-MM-dd')
      nights.set(night, [...(nights.get(night) ?? []), { start, end: new Date(set.ends_at ?? NaN), bookUrl: set.book_url }])
    }

    const text = pageLines(course.description ?? '').join('\n')
    for (const [night, sets] of nights) {
      sets.sort((a, b) => a.start.getTime() - b.start.getTime())
      const startsAt = sets[0]!.start
      const endsAt = sets.at(-1)!.end
      if (startsAt < options.now || startsAt > options.until) continue
      events.push({
        title,
        description: text.length >= 20 ? course.description : undefined,
        startsAt,
        endsAt: endsAt > startsAt ? endsAt : undefined,
        yearGiven: true,
        dateIsLocal: true,
        ageRestriction: statedAge(text),
        coverCharge: findCover(course.tickets),
        ticketUrl: parseUrl(sets[0]!.bookUrl)?.href ?? sourceUrl,
        sourceUrl,
        sourceEventId: `${options.idPrefix}-viewcy-${course.uuid}-${night}`,
        imageUrl: parseUrl(course.featured_image)?.href,
      })
    }
  }
  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

export abstract class ViewcyScraper implements BaseScraper {
  config: ViewcyScraperConfig

  constructor(config: ViewcyScraperConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      events = parseViewcy(await politeFetchJson(`https://www.viewcy.com/api/o/${this.config.organization}/courses`), {
        timezone: this.config.timezone,
        idPrefix: this.config.id,
        now,
        unread: failedUrls,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
      })
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
