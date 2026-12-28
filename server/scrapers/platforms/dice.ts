import * as cheerio from 'cheerio'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { statedAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { detailPages } from '../utils/detail-pages'
import { politeFetchText } from '../utils/polite-fetch'
import { priceRange } from '../utils/price'

/**
 * Shared adapter for venues that sell tickets through DICE. Reads the venue's
 * public page on dice.fm, which lists its next 30 shows, then each show's page
 * for its text and age. Both carry the show as schema.org data. No key is used.
 */

export interface DiceScraperConfig extends ScraperConfig {
  // The venue's page, https://dice.fm/venue/...
  url: string
}

export interface DiceOptions {
  idPrefix: string
  now: Date
  // Shows after this are left out
  until: Date
}

interface DiceEvent {
  url?: string
  name?: string
  description?: string
  startDate?: string
  endDate?: string
  doorTime?: string
  eventStatus?: string
  image?: string[]
  offers?: { priceCurrency?: string; lowPrice?: string; highPrice?: string }
}

const WINDOW_DAYS = 180
// The most a venue's page lists
const PAGE_SIZE = 30

function structuredData(html: string, type: RegExp): Record<string, unknown> | undefined {
  const $ = cheerio.load(html)
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try {
      const data = JSON.parse($(script).text())
      if (type.test(String(data?.['@type']))) return data
    } catch {
      // Another block may still be readable
    }
  }
  return undefined
}

function date(value: string | undefined): Date | undefined {
  const parsed = new Date(value ?? NaN)
  return isNaN(parsed.getTime()) ? undefined : parsed
}

/** The shows on a venue's page. Throws when the page is not a venue's. Exported for testing. */
export function parseDiceVenue(html: string, options: DiceOptions): { events: ScrapedEvent[]; unread: string[]; listedThrough: Date | undefined } {
  const venue = structuredData(html, /^Place$/)
  if (!venue) throw new Error('Page has no venue on it')
  const listed = (venue.event ?? []) as DiceEvent[]

  const events: ScrapedEvent[] = []
  const unread: string[] = []
  let unknown = false
  let last: Date | undefined
  for (const show of listed) {
    const startsAt = date(show.startDate)
    const link = parseUrl(show.url)
    const url = link && /^(?:www\.)?dice\.fm$/.test(link.host) ? link : undefined
    const id = url?.pathname.match(/^\/event\/([\w-]+)$/)?.[1]
    const title = show.name?.replace(/\s+/g, ' ').trim()
    if (!startsAt || !url || !id || !title) {
      if (url && id) unread.push(url.href)
      else unknown = true
      continue
    }
    if (!last || startsAt > last) last = startsAt
    if (startsAt < options.now || startsAt > options.until || /Cancel|Postponed/.test(show.eventStatus ?? '')) continue

    const endsAt = date(show.endDate)
    events.push({
      title,
      startsAt,
      endsAt: endsAt && endsAt > startsAt ? endsAt : undefined,
      yearGiven: true,
      dateIsLocal: true,
      coverCharge: show.offers?.priceCurrency === 'USD'
        ? priceRange([show.offers.lowPrice, show.offers.highPrice].map(price => parseFloat(price ?? '')))
        : undefined,
      ticketUrl: url.href,
      sourceUrl: url.href,
      sourceEventId: `${options.idPrefix}-dice-${id}`,
      imageUrl: parseUrl(show.image?.[0])?.href,
    })
  }
  if (listed.length > 0 && !last) throw new Error('The shows on the page could not be read')

  // With one that could be any saved show, none is taken as gone
  if (unknown) return { events, unread, listedThrough: options.now }
  return { events, unread, listedThrough: listed.length >= PAGE_SIZE || /"load_more":\s*true/.test(html) ? last : undefined }
}

/** Adds what only the show's own page says. Exported for testing. */
export function addDiceDetails(event: ScrapedEvent, html: string): ScrapedEvent {
  // MusicEvent, TheaterEvent, ComedyEvent and so on
  const show = structuredData(html, /Event$/) as DiceEvent | undefined
  if (!show) throw new Error('Page has no show on it')
  const doorsAt = date(show.doorTime)
  // The text is written with star marks for bold
  const description = show.description?.replace(/\*+/g, '').trim() || undefined
  return {
    ...event,
    description,
    doorsAt: doorsAt && doorsAt < event.startsAt ? doorsAt : undefined,
    ageRestriction: description ? statedAge(description) : undefined,
  }
}

export abstract class DiceVenueScraper implements BaseScraper {
  config: DiceScraperConfig

  constructor(config: DiceScraperConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const events: ScrapedEvent[] = []
    const failedUrls: string[] = []
    let listedThrough: Date | undefined
    try {
      const now = new Date()
      const venue = parseDiceVenue(await politeFetchText(this.config.url), {
        idPrefix: this.config.id,
        now,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
      })
      listedThrough = venue.listedThrough
      failedUrls.push(...venue.unread)
      const readPage = detailPages(this.config.url)
      for (const event of venue.events) {
        try {
          events.push(addDiceDetails(event, await readPage(event.sourceUrl)))
        } catch (error) {
          // Told to stop: ask for nothing more
          if (error instanceof Error && /^HTTP (?:403|429)\b/.test(error.message)) throw error
          failedUrls.push(event.sourceUrl)
        }
      }
      if (events.length === 0 && failedUrls.length > 0) throw new Error('None of the show pages could be read')
      console.log(`[${this.config.name}] Scraped ${events.length} events, ${failedUrls.length} failed`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, listedThrough, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
