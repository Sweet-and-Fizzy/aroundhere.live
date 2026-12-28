import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { decodeHtmlEntities } from '../../utils/html'
import { findStartTime, pageLines } from '../utils/page-times'
import { politeFetchJson } from '../utils/polite-fetch'

/**
 * Shared adapter for WordPress sites running The Events Calendar (Tribe).
 * Reads the plugin's public REST API, /wp-json/tribe/events/v1/events, which
 * pages through upcoming events 50 at a time.
 *
 * The older Western MA Tribe scrapers (luthiers, progression-brewing,
 * de-la-luz) predate this and keep their own code.
 */

export interface TribeScraperConfig extends ScraperConfig {
  // Site root, e.g. https://www.pangeanyc.com
  siteUrl: string
  // Listings the venue posts that are not events
  skipTitle?: RegExp
  // Takes out what a venue adds to its titles, such as the room and the time
  cleanTitle?: (title: string) => string
  // How many days ahead to list, when the usual window is too much
  windowDays?: number
}

export interface TribeParseOptions {
  siteUrl: string
  timezone: string
  idPrefix: string
  now: Date
  // Events after this are left out: the window asked for, if a site ignores it
  until: Date
  skipTitle?: RegExp
  cleanTitle?: (title: string) => string
}

const PER_PAGE = 50
// 1,000 events. A longer calendar fails the run rather than lose its later shows.
const MAX_PAGES = 20
// The nightly run allows for a scraper taking five minutes, and one page may take one
const LONGEST_READ_MS = 3 * 60_000
// How far ahead to ask for. Bar calendars with weekly residencies list two
// years of repeats; save-events also rejects dates more than 300 days out.
const WINDOW_DAYS = 180

interface TribeEvent {
  id?: number
  status?: string
  title?: string
  description?: string
  excerpt?: string
  url?: string
  all_day?: boolean
  start_date?: string
  end_date?: string
  hide_from_listings?: boolean
  image?: false | { url?: string; sizes?: { large?: { url?: string } } }
  cost?: string
  website?: string
  categories?: Array<{ name?: string }>
}

// "[vc_row type=...]", "[/vc_column]": page-builder markup left in the post body
// Each stops at the next opening mark, so an unclosed one cannot make the search crawl
const SHORTCODE = /\[\/?[a-z][\w-]*(?:\s[^[\]]*)?\]/gi
const WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00:00'

// Ticket sellers whose links in a description are the way to buy
const TICKET_HOSTS = [
  'dice.fm',
  'eventbrite.com',
  'axs.com',
  'ticketmaster.com',
  'eventim.us',
  'etix.com',
  'tixr.com',
  'ticketweb.com',
  'seetickets.us',
  'cur8.com',
  'posh.vip',
  'showclix.com',
  'ticketleap.events',
  'universe.com',
  'simpletix.com',
  'prekindle.com',
  'holdmyticket.com',
  'ovationtix.com',
  'tix.com',
]

function isTicketHost(url: URL): boolean {
  const host = url.hostname.replace(/^www\./, '')
  return TICKET_HOSTS.some(ticketHost => host === ticketHost || host.endsWith(`.${ticketHost}`))
}

function parseUrl(value: string | undefined): URL | undefined {
  if (!value || !/^https?:\/\//i.test(value.trim())) return undefined
  try {
    return new URL(value.trim())
  } catch {
    return undefined
  }
}

function sameSite(url: URL, siteUrl: string): boolean {
  const strip = (host: string) => host.replace(/^www\./, '')
  return strip(url.hostname) === strip(new URL(siteUrl).hostname)
}

function findTicketUrl(event: TribeEvent, siteUrl: string): string | undefined {
  // The "Event Website" field: a ticket page on some sites, the venue's own site on others
  const website = parseUrl(decodeHtmlEntities(event.website ?? ''))
  if (website && !sameSite(website, siteUrl)) return website.href

  for (const match of (event.description ?? '').matchAll(/href=["']([^"']+)["']/gi)) {
    const link = parseUrl(decodeHtmlEntities(match[1] ?? ''))
    if (link && isTicketHost(link)) return link.href
  }
  return undefined
}

function visibleText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^<>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function parseDescription(event: TribeEvent): string | undefined {
  for (const field of [event.description, event.excerpt]) {
    const body = (field ?? '').replace(SHORTCODE, '').trim()
    if (visibleText(body).length >= 20) return body
  }
  return undefined
}

const SMALLEST_PICTURE = 200

/** The listing's picture, or else the first one of the venue's own in its text. */
function imageUrl(event: TribeEvent, siteUrl: string): string | undefined {
  const own = event.image && (event.image.sizes?.large?.url || event.image.url)
  if (own) return own

  for (const [tag] of (event.description ?? '').matchAll(/<img\b[^<>]*>/gi)) {
    const width = Number(tag.match(/\bwidth=["']?(\d+)/i)?.[1] ?? SMALLEST_PICTURE)
    const src = parseUrl(decodeHtmlEntities(tag.match(/\ssrc=["']([^"']+)["']/i)?.[1] ?? ''))
    if (!src || width < SMALLEST_PICTURE || !sameSite(src, siteUrl)) continue
    src.protocol = 'https:'
    return src.href
  }
  return undefined
}

/**
 * Convert one page of the Tribe REST API into scraped events. Times are read
 * from start_date, the wall-clock time the venue typed, in the venue's time
 * zone: some sites leave WordPress set to UTC, which makes utc_start_date
 * wrong. Throws when the body has no events list. Exported for testing.
 */
export function parseTribeEvents(body: unknown, options: TribeParseOptions): ScrapedEvent[] {
  const list = (body as { events?: unknown } | null)?.events
  if (!Array.isArray(list)) throw new Error('Tribe response has no events array')

  const events: ScrapedEvent[] = []
  for (const item of list as TribeEvent[]) {
    if (item.status && item.status !== 'publish') continue
    if (item.hide_from_listings) continue

    const title = decodeHtmlEntities(item.title ?? '').replace(/\s+/g, ' ').trim()
    const start = item.start_date?.match(WALL_CLOCK)
    if (!item.id || !title || !start) continue
    if (options.skipTitle?.test(title)) continue
    // "CANCELED | Recital" goes on to the save step as a notice, which takes the saved show down

    const [, date, clock] = start
    const description = parseDescription(item)

    let startsAt: Date
    let startTimeUnknown: true | undefined
    let endsAt: Date | undefined
    if (item.all_day) {
      // An all-day listing has no time of its own; some venues give the set times in the text
      const time = description ? findStartTime(pageLines(description)) : null
      if (time) {
        const hhmm = `${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}:00`
        startsAt = fromZonedTime(`${date}T${hhmm}`, options.timezone)
      } else {
        startsAt = fromZonedTime(`${date}T${PLACEHOLDER_TIME}`, options.timezone)
        startTimeUnknown = true
      }
      // Still listed for the rest of its day
      if (fromZonedTime(`${date}T23:59:59`, options.timezone) < options.now) continue
    } else {
      startsAt = fromZonedTime(`${date}T${clock}`, options.timezone)
      if (startsAt < options.now) continue
      const end = item.end_date?.match(WALL_CLOCK)
      if (end) {
        const parsed = fromZonedTime(`${end[1]}T${end[2]}`, options.timezone)
        if (parsed > startsAt) endsAt = parsed
      }
    }
    if (isNaN(startsAt.getTime()) || startsAt > options.until) continue

    const genres = (item.categories ?? [])
      .map(category => decodeHtmlEntities(category.name ?? '').trim())
      .filter(Boolean)

    events.push({
      title: options.cleanTitle?.(title) || title,
      description,
      startsAt,
      startTimeUnknown,
      // start_date always carries the year
      yearGiven: true,
      dateIsLocal: true,
      endsAt,
      coverCharge: decodeHtmlEntities(item.cost ?? '').trim() || undefined,
      ticketUrl: findTicketUrl(item, options.siteUrl),
      sourceUrl: parseUrl(item.url)?.href ?? options.siteUrl,
      sourceEventId: `${options.idPrefix}-tribe-${item.id}`,
      imageUrl: imageUrl(item, options.siteUrl),
      genres: genres.length > 0 ? genres : undefined,
    })
  }

  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

/**
 * Fetch pages of the REST API by following next_rest_url. Throws rather than
 * return part of a calendar (too many pages, too slow, a next link to another
 * site): the save step would cancel the saved shows left out. Exported for testing.
 */
export async function fetchTribePages(
  firstUrl: string,
  fetchJson: (url: string) => Promise<unknown>,
  maxPages = MAX_PAGES,
  now: () => number = Date.now
): Promise<unknown[]> {
  const startedAt = now()
  const pages: unknown[] = []
  let url = firstUrl

  while (pages.length < maxPages) {
    if (now() - startedAt >= LONGEST_READ_MS) throw new Error('Calendar is too slow to read; not saving part of it')
    const page = await fetchJson(url)
    pages.push(page)
    const next = (page as { next_rest_url?: unknown } | null)?.next_rest_url
    if (typeof next !== 'string') return pages
    const link = parseUrl(next)
    if (!link || !sameSite(link, firstUrl)) throw new Error('Calendar goes on at another site; not saving part of it')
    url = next
  }

  throw new Error(`Calendar has more than ${maxPages} pages; not saving part of it`)
}

function windowEnd(now: Date, days = WINDOW_DAYS): Date {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000)
}

export function tribeEventsUrl(siteUrl: string, timezone: string, now: Date, days?: number): string {
  const end = windowEnd(now, days)
  const params = new URLSearchParams({
    start_date: formatInTimeZone(now, timezone, 'yyyy-MM-dd'),
    end_date: formatInTimeZone(end, timezone, 'yyyy-MM-dd'),
    per_page: String(PER_PAGE),
  })
  return `${siteUrl.replace(/\/+$/, '')}/wp-json/tribe/events/v1/events?${params}`
}

export abstract class TribeEventsScraper implements BaseScraper {
  config: TribeScraperConfig

  constructor(config: TribeScraperConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const events: ScrapedEvent[] = []

    try {
      const now = new Date()
      const options = {
        siteUrl: this.config.siteUrl,
        timezone: this.config.timezone,
        idPrefix: this.config.id,
        now,
        skipTitle: this.config.skipTitle,
        cleanTitle: this.config.cleanTitle,
        // The API's end_date is a whole day, so a day of slack
        until: new Date(windowEnd(now, this.config.windowDays).getTime() + 24 * 60 * 60 * 1000),
      }
      const pages = await fetchTribePages(
        tribeEventsUrl(this.config.siteUrl, this.config.timezone, now, this.config.windowDays),
        politeFetchJson
      )
      const seen = new Set<string>()
      for (const page of pages) {
        for (const event of parseTribeEvents(page, options)) {
          if (seen.has(event.sourceEventId!)) continue
          seen.add(event.sourceEventId!)
          events.push(event)
        }
      }
      console.log(`[${this.config.name}] Scraped ${events.length} events from ${pages.length} page(s)`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }

    return {
      success: errors.length === 0,
      events,
      errors,
      scrapedAt: new Date(),
      duration: Date.now() - startTime,
    }
  }
}
