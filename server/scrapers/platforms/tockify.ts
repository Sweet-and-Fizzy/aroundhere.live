import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import * as cheerio from 'cheerio'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseAge } from '../utils/ages'
import { isTicketHost, parseUrl } from '../utils/links'
import { findStartTime } from '../utils/page-times'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Shared adapter for Tockify calendars. Tockify asks robots not to use its JSON
 * and feeds under /api/, so this reads the calendar's own page at
 * tockify.com/<calendar>, which carries the events it is about to show, 12 to 15
 * at a time. ?startms= opens the page at a later day.
 */

export interface TockifyScraperConfig extends ScraperConfig {
  // The calendar's short name, as in the venue's embed code
  calendar: string
  // Listings the venue posts that are not events
  skipTitle?: RegExp
}

export interface TockifyOptions extends Pick<TockifyScraperConfig, 'calendar' | 'skipTitle'> {
  timezone: string
  idPrefix: string
  now: Date
  // Events after this are left out
  until: Date
  // Filled with the listings that could not be read
  unread?: string[]
}

interface TockifyEvent {
  eid?: { uid?: string; tid?: number }
  when?: { start?: { millis?: number }; end?: { millis?: number }; allDay?: boolean }
  content?: {
    summary?: { text?: string }
    previewText?: string
    customButtonText?: string
    customButtonLink?: string
  }
  status?: { name?: string }
}

interface TockifyPage {
  events: ScrapedEvent[]
  // Every entry on the page, whether kept or not
  keys: string[]
  hasNext: boolean
  lastStart?: number
}

const WINDOW_DAYS = 180
// About 600 events. A longer calendar fails the run rather than lose its later shows.
const MAX_PAGES = 40
const LONGEST_DOORS_MS = 3 * 60 * 60 * 1000
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00:00'
const AGE = /\ball ages\b|\b(?:16|18|21)\s*(?:\+|(?:and|&)\s*(?:over|up|older)\b)/i

/** "$10 cover" from "Doors 8:00 pm - 21+ - $10 cover (cash only venue)" */
function findCover(lines: string[]): string | undefined {
  for (const part of lines.flatMap(line => line.split(/\s*\|\s*|\s+-\s+|,\s+/))) {
    if (/\bno cover\b/i.test(part)) return 'No cover'
    if (/^free\b/i.test(part)) return 'Free'
    if (!/\$\d/.test(part)) continue
    const price = part.replace(/\(cash[^)]*\)/i, '').trim()
    return price.length <= 60 ? price : price.match(/\$\d+(?:\.\d{2})?/)?.[0]
  }
  return undefined
}

/** The data the page starts from, in its window.tkf script. */
function pageData(html: string): { events: TockifyEvent[]; hasNext: boolean } {
  const json = html.match(/window\.tkf\s*=\s*(\{[\s\S]*?\});\s*<\/script>/)?.[1]
  try {
    const query = JSON.parse(json ?? '').bootdata.query
    // The view the owner chose. "upcoming" is another list, for the page's own use.
    const view = query.agenda ?? query.pinboard
    if (Array.isArray(view.events) && typeof view.metaData.hasNext === 'boolean') {
      return { events: view.events, hasNext: view.metaData.hasNext }
    }
  } catch {
    // Reported below
  }
  throw new Error('Page has no calendar data')
}

/** Pictures by event address, from the page's schema.org data. */
function pictures(html: string): Map<string, string> {
  const found = new Map<string, string>()
  const $ = cheerio.load(html)
  $('script[type="application/ld+json"]').each((_, script) => {
    try {
      const items: unknown = JSON.parse($(script).text())
      for (const item of (Array.isArray(items) ? items : [items]) as Array<{ url?: string; image?: { url?: string } }>) {
        const image = parseUrl(item.image?.url)
        if (item.url && image) found.set(item.url, image.href)
      }
    } catch {
      // The pictures are extra
    }
  })
  return found
}

/** One page of a calendar. Throws when the page does not carry its events. Exported for testing. */
export function parseTockifyPage(html: string, options: TockifyOptions): TockifyPage {
  const data = pageData(html)
  const images = pictures(html)
  const events: ScrapedEvent[] = []
  const keys: string[] = []
  let lastStart: number | undefined

  for (const item of data.events) {
    const uid = item.eid?.uid
    const tid = item.eid?.tid
    const start = item.when?.start?.millis
    if (!uid || !tid || !start) {
      if (uid && tid) options.unread?.push(`https://tockify.com/${options.calendar}/detail/${uid}/${tid}`)
      continue
    }
    keys.push(`${uid}/${tid}`)
    lastStart = Math.max(lastStart ?? 0, start)

    // Google Calendar owners put a second line in the title
    const title = (item.content?.summary?.text ?? '').split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ')
    if (!title || options.skipTitle?.test(title)) continue
    if (/cancel|postpone/i.test(item.status?.name ?? '')) continue

    const listed = new Date(start)
    const date = formatInTimeZone(listed, options.timezone, 'yyyy-MM-dd')
    const text = item.content?.previewText?.trim() ?? ''
    const lines = text.split('\n').map(line => line.trim()).filter(Boolean)

    let startsAt = listed
    let doorsAt: Date | undefined
    let endsAt: Date | undefined
    if (item.when?.allDay) {
      startsAt = fromZonedTime(`${date}T${PLACEHOLDER_TIME}`, options.timezone)
    } else {
      // Venues enter the door time and write the show time in the text
      const time = findStartTime(lines)
      const show = time && fromZonedTime(`${date}T${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}:00`, options.timezone)
      if (show && show > listed && show.getTime() - listed.getTime() <= LONGEST_DOORS_MS) {
        startsAt = show
        doorsAt = listed
      }
      const end = item.when?.end?.millis
      if (end && end > startsAt.getTime()) endsAt = new Date(end)
    }
    const over = item.when?.allDay ? fromZonedTime(`${date}T23:59:59`, options.timezone) : startsAt
    if (over < options.now || startsAt > options.until) continue

    const sourceUrl = `https://tockify.com/${options.calendar}/detail/${uid}/${tid}`
    const button = parseUrl(item.content?.customButtonLink)
    events.push({
      title,
      description: text.length >= 20 ? text : undefined,
      startsAt,
      startTimeUnknown: item.when?.allDay ? true : undefined,
      yearGiven: true,
      dateIsLocal: true,
      doorsAt,
      endsAt,
      ageRestriction: parseAge(text.match(AGE)?.[0]),
      coverCharge: findCover(lines),
      ticketUrl: button && (isTicketHost(button) || /\btickets?\b/i.test(item.content?.customButtonText ?? '')) ? button.href : undefined,
      sourceUrl,
      // The date, not the time in the event's address, so a corrected time is the same event
      sourceEventId: `${options.idPrefix}-tockify-${uid}-${date}`,
      imageUrl: images.get(sourceUrl),
    })
  }
  if (data.events.length > 0 && keys.length === 0) throw new Error('The events on the page could not be read')

  return { events, keys, hasNext: data.hasNext, lastStart }
}

/** Some shows are entered twice, once by hand and once as a repeat. */
function withoutDoubles(events: ScrapedEvent[]): ScrapedEvent[] {
  const uid = (event: ScrapedEvent) => Number(event.sourceEventId!.match(/-tockify-(\d+)/)?.[1] ?? 0)
  const kept = new Map<string, ScrapedEvent>()
  for (const event of events) {
    const key = `${event.startsAt.getTime()} ${event.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')}`
    const other = kept.get(key)
    // Always the older entry, so the choice does not change between runs
    if (!other || uid(event) < uid(other)) kept.set(key, event)
  }
  return [...kept.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

/**
 * Reads a calendar page by page to the end of the window. Throws rather than
 * return part of it: the save step would cancel the saved shows left out.
 * Exported for testing.
 */
export async function readTockify(options: TockifyOptions, fetchPage: (url: string) => Promise<string>): Promise<{ events: ScrapedEvent[]; pages: number }> {
  const base = `https://tockify.com/${options.calendar}`
  const seen = new Set<string>()
  const events: ScrapedEvent[] = []
  let url = base

  for (let pages = 1; pages <= MAX_PAGES; pages++) {
    const page = parseTockifyPage(await fetchPage(url), options)
    if (pages === 1 && page.keys.length === 0) throw new Error('Calendar has no events')

    const fresh = new Set(page.keys.filter(key => !seen.has(key)))
    fresh.forEach(key => seen.add(key))
    for (const event of page.events) {
      const key = event.sourceUrl.split('/').slice(-2).join('/')
      if (!fresh.has(key)) continue
      // Two sets of one show on one day
      if (events.some(other => other.sourceEventId === event.sourceEventId)) {
        event.sourceEventId += `-${formatInTimeZone(event.startsAt, options.timezone, 'HHmm')}`
      }
      events.push(event)
    }

    if (!page.hasNext || (page.lastStart && page.lastStart > options.until.getTime())) return { events: withoutDoubles(events), pages }
    if (fresh.size === 0) throw new Error('Calendar does not move on; not saving part of it')
    url = `${base}?startms=${page.lastStart}`
  }
  throw new Error(`Calendar has more than ${MAX_PAGES} pages; not saving part of it`)
}

export abstract class TockifyScraper implements BaseScraper {
  config: TockifyScraperConfig

  constructor(config: TockifyScraperConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const result = await readTockify({
        ...this.config,
        idPrefix: this.config.id,
        now,
        unread: failedUrls,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
      }, politeFetchText)
      events = result.events
      console.log(`[${this.config.name}] Scraped ${events.length} events from ${result.pages} page(s)`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
