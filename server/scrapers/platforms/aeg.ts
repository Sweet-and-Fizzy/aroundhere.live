import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { decodeHtmlEntities } from '../../utils/html'
import { politeFetchJson } from '../utils/polite-fetch'

/**
 * Shared adapter for AEG / Bowery Presents venues. Their sites are JS shells
 * that load a static, public events.json from AEG's blob storage (no key).
 * Some venues have their own file; others are only in the combined Bowery
 * Presents file, which holds every venue and is filtered here by venue id.
 */

export interface AegScraperConfig extends ScraperConfig {
  feedUrl: string
  // AEG's venue id; a feed can hold several venues and only this one is kept
  aegVenueId: string
}

export interface AegParseOptions {
  venueId: string
  timezone: string
  idPrefix: string
  // Listing page for a show with no ticket link
  fallbackUrl: string
  now: Date
  // Events after this are left out (see HORIZON_DAYS)
  until: Date
}

// The feeds list shows a year or more ahead. Their dates carry the year
// (yearGiven), so the save step keeps them as given up to two years out.
const HORIZON_DAYS = 540

interface AegMedia {
  width?: number
  file_name?: string
}

interface AegEvent {
  eventId?: string
  active?: boolean
  private?: boolean
  title?: {
    eventTitleText?: string | null
    supportingText?: string | null
  }
  age?: string | null
  eventDateTime?: string | null
  doorDateTime?: string | null
  ticketing?: { statusId?: number; status?: string | null; url?: string | null } | null
  ticketPrice?: string | null
  ticketPriceLow?: string | null
  ticketPriceHigh?: string | null
  bio?: string | null
  description?: string | null
  venue?: { venueId?: string } | null
  media?: Record<string, AegMedia> | AegMedia[] | null
}

const CANCELLED_STATUS_ID = 2
// Doors open at most this long before the show; an earlier time belongs to another date
const MOST_HOURS_BEFORE_DOORS = 4
const OFF_STATUS = /cancel|postpon/i
// "CANCELLED - Band", "POSTPONED: Band". The separator keeps "Cancelled Plans" an event.
const OFF_TITLE = /^\s*(cancell?ed|postponed)\s*[-:–—|]/i

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00:00'

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Text of an HTML fragment, for judging whether it says anything. */
function visibleText(html: string | null | undefined): string {
  if (!html) return ''
  return decodeHtmlEntities(html.replace(/<[^<>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function largestImage(media: AegEvent['media']): string | undefined {
  if (!media) return undefined
  const items = Array.isArray(media) ? media : Object.values(media)
  return items
    .filter(item => item.file_name)
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.file_name
}

// "$0" is what the feeds hold when no price was entered
function priceAmount(value: string | null | undefined): number | undefined {
  const amount = Number((value ?? '').replace(/[$,\s]/g, ''))
  return Number.isFinite(amount) && amount > 0 ? amount : undefined
}

function formatAmount(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`
}

function parsePrice(event: AegEvent): string | undefined {
  // Free text such as "$20 ADV / $25 DOS", used as written unless it is only a zero
  const text = event.ticketPrice == null ? '' : String(event.ticketPrice).trim()
  if (text && /[1-9]/.test(text)) return text
  const low = priceAmount(event.ticketPriceLow)
  const high = priceAmount(event.ticketPriceHigh)
  if (low === undefined && high === undefined) return undefined
  const min = low ?? high!
  const max = high ?? low!
  return min === max ? formatAmount(min) : `${formatAmount(min)}-${formatAmount(max)}`
}

const AGE_TO_ENTER: Record<string, ScrapedEvent['ageRestriction']> = {
  16: 'SIXTEEN_PLUS',
  18: 'EIGHTEEN_PLUS',
  21: 'TWENTY_ONE_PLUS',
}

function parseAge(age: string | null | undefined): ScrapedEvent['ageRestriction'] {
  if (!age) return undefined
  // "All Ages to Enter, 21 & Over to Drink" lets everyone in
  if (/\ball ages/i.test(age)) return 'ALL_AGES'
  // The first age is the one to get in: "16+ (21+ to drink)". 12+ has no
  // matching value; the venue default applies.
  const first = age.replace(/\bunder\s*\d+/gi, '').match(/\b(16|18|21)\b/)?.[1]
  return first ? AGE_TO_ENTER[first] : undefined
}

function parseDescription(event: AegEvent): string | undefined {
  // The bio is about the act. The feed's description is often the venue's
  // standard text (a per-ticket charity line, a terrace upsell), so it is only
  // used when there is no bio.
  const body = visibleText(event.bio).length >= 20 ? event.bio! : visibleText(event.description) ? event.description! : ''
  const support = event.title?.supportingText?.trim()
  const parts: string[] = []
  if (support) parts.push(`<p>With ${escapeHtml(decodeHtmlEntities(support))}</p>`)
  if (body) parts.push(body.trim())
  return parts.length > 0 ? parts.join('\n') : undefined
}

/**
 * The notice title for a show that is off ("CANCELLED - Band"), or undefined
 * when it is on. The save step takes the saved show down when it sees one.
 */
function offTitle(event: AegEvent, title: string): string | undefined {
  if (OFF_TITLE.test(title)) return title
  const status = event.ticketing
  if (status?.status && /postpon/i.test(status.status)) return `POSTPONED - ${title}`
  if (status?.statusId === CANCELLED_STATUS_ID || (status?.status && OFF_STATUS.test(status.status))) {
    return `CANCELLED - ${title}`
  }
  return undefined
}

/**
 * Convert an AEG events.json body into scraped events for one venue. Throws
 * when the body has no events list, so a moved or broken feed is reported as a
 * scrape error instead of an empty calendar. Exported for testing.
 */
export function parseAegEvents(feed: unknown, options: AegParseOptions): ScrapedEvent[] {
  const list = (feed as { events?: unknown } | null)?.events
  if (!Array.isArray(list)) throw new Error('AEG feed has no events array')

  const events: ScrapedEvent[] = []
  for (const item of list as Array<AegEvent | null>) {
    if (item?.venue?.venueId !== options.venueId) continue
    if (item.active === false || item.private === true) continue

    const title = decodeHtmlEntities(item.title?.eventTitleText ?? '').replace(/\s+/g, ' ').trim()
    const when = item.eventDateTime?.trim() ?? ''
    if (!item.eventId || !title) continue

    // Cancelled shows with no new date carry "TBD" here
    const timeKnown = DATE_TIME.test(when)
    if (!timeKnown && !DATE_ONLY.test(when)) continue
    const startsAt = fromZonedTime(timeKnown ? when : `${when}T${PLACEHOLDER_TIME}`, options.timezone)
    if (isNaN(startsAt.getTime()) || startsAt < options.now || startsAt > options.until) continue

    const sourceEventId = `${options.idPrefix}-aeg-${item.eventId}`
    const notice = offTitle(item, title)
    if (notice) {
      events.push({ title: notice, startsAt, startTimeUnknown: timeKnown ? undefined : true, yearGiven: true, dateIsLocal: true, sourceUrl: options.fallbackUrl, sourceEventId })
      continue
    }

    let doorsAt: Date | undefined
    const doors = item.doorDateTime?.trim()
    if (timeKnown && doors && DATE_TIME.test(doors)) {
      const parsed = fromZonedTime(doors, options.timezone)
      // A moved show can keep the door time of its old date
      if (parsed <= startsAt && startsAt.getTime() - parsed.getTime() <= MOST_HOURS_BEFORE_DOORS * 3_600_000) doorsAt = parsed
    }

    const link = item.ticketing?.url
    const ticketUrl = typeof link === 'string' && /^https?:\/\//i.test(link.trim()) ? link.trim() : undefined

    events.push({
      title,
      description: parseDescription(item),
      startsAt,
      startTimeUnknown: timeKnown ? undefined : true,
      yearGiven: true,
      dateIsLocal: true,
      doorsAt,
      coverCharge: parsePrice(item),
      ageRestriction: parseAge(item.age),
      ticketUrl,
      // The feed has no venue-site page per show; the ticket page is the listing
      sourceUrl: ticketUrl || options.fallbackUrl,
      sourceEventId,
      imageUrl: largestImage(item.media),
    })
  }

  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

// The combined feed is about 9 MB. Venues read in the same run share one download.
const FEED_CACHE_MS = 10 * 60 * 1000
const feedCache = new Map<string, { at: number; body: Promise<unknown> }>()

/** Fetch a feed, reusing a download made in the last few minutes. Exported for testing. */
export function fetchAegFeed(url: string): Promise<unknown> {
  const cached = feedCache.get(url)
  if (cached && Date.now() - cached.at < FEED_CACHE_MS) return cached.body

  const body = politeFetchJson(url)
  const entry = { at: Date.now(), body }
  feedCache.set(url, entry)
  // A failed download is not kept, so the next venue tries again
  body.catch(() => forget(url, entry))
  // Nor is a good one once the run is over: the server runs all day
  setTimeout(() => forget(url, entry), FEED_CACHE_MS).unref?.()
  return body
}

function forget(url: string, entry: { at: number; body: Promise<unknown> }) {
  if (feedCache.get(url) === entry) feedCache.delete(url)
}

/** The feeds held for reuse. Exported for testing. */
export function aegFeedsHeld(): string[] {
  return [...feedCache.keys()]
}

export abstract class AegScraper implements BaseScraper {
  config: AegScraperConfig

  constructor(config: AegScraperConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    let events: ScrapedEvent[] = []

    try {
      const feed = await fetchAegFeed(this.config.feedUrl)
      const now = new Date()
      events = parseAegEvents(feed, {
        venueId: this.config.aegVenueId,
        timezone: this.config.timezone,
        idPrefix: this.config.id,
        fallbackUrl: this.config.url,
        now,
        until: new Date(now.getTime() + HORIZON_DAYS * 24 * 60 * 60 * 1000),
      })
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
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
