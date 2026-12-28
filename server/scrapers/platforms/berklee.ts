import * as cheerio from 'cheerio'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseUrl } from '../utils/links'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Shared adapter for the rooms on Berklee's event calendar, a list of ten events
 * at a time. The "Google Calendar" link on each holds its full date, time and
 * text, so event pages are not opened.
 *
 * Berklee asks robots not to follow ?page= links, so later events are reached
 * with the calendar's own date filter, and to wait ten seconds between requests.
 */

export interface BerkleeScraperConfig extends ScraperConfig {
  // The room's number in the calendar's venue filter
  roomId: string
  // The room's name as the calendar writes it
  roomName: string
}

export interface BerkleeOptions extends Pick<BerkleeScraperConfig, 'roomId' | 'roomName'> {
  timezone: string
  idPrefix: string
  now: Date
  until: Date
  // Filled with the listings that could not be read
  unread?: string[]
}

interface BerkleePage {
  events: ScrapedEvent[]
  // The last date listed, kept or not
  lastDate?: string
  hasNext: boolean
}

const SITE = 'https://www.berklee.edu'
const WINDOW_DAYS = 180
const MAX_PAGES = 20
const CRAWL_DELAY_MS = 10_000
const CALENDAR_START = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})\d{2}\//
const CLOCK = /\d\s*(?::\d{2})?\s*[ap]\.?m\b|\bnoon\b|\bmidnight\b/i
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00'

// Not shows here: open days for applicants, training and feedback sessions for
// students, and shows now at another venue ("Will Linley—Moved to Brighton Music Hall")
const NOT_A_SHOW = /\badmissions\b|\bartist development day\b|\blistening session\b/i

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Dates are yyyy-mm-dd. The filter is ignored unless both ends are given with times. */
export function berkleeCalendarUrl(roomId: string, from: string, to: string): string {
  const params = new URLSearchParams({
    [`venue[${roomId}]`]: roomId,
    'date_range[min]': `${from} 00:00:00`,
    'date_range[max]': `${to} 23:59:59`,
  })
  return `${SITE}/event-calendar?${params}`
}

/** One page of the calendar. Throws when it is not the calendar, or no row can be read. Exported for testing. */
export function parseBerkleeCalendar(html: string, options: BerkleeOptions): BerkleePage {
  const $ = cheerio.load(html)
  if ($('form[id^="views-exposed-form-event-calendar"]').length === 0) throw new Error('Page is not the event calendar')

  const events: ScrapedEvent[] = []
  const rows = $('.views-row').toArray()
  let lastDate: string | undefined
  for (const element of rows) {
    const row = $(element)
    // Each row is there twice, for phones and for wide screens
    const heading = row.find('h4').first()
    const title = squash(heading.text())
    const path = heading.closest('a').attr('href')
    const calendar = parseUrl(row.find('a[href*="calendar.google.com"]').first().attr('href'))?.searchParams
    const start = calendar?.get('dates')?.match(CALENDAR_START)
    if (!title || !path || !calendar || !start) {
      if (path) options.unread?.push(new URL(path, SITE).href)
      continue
    }

    const date = `${start[1]}-${start[2]}-${start[3]}`
    if (!lastDate || date > lastDate) lastDate = date
    const movedTo = title.match(/\bmoved to\b(.*)/i)?.[1]
    if (NOT_A_SHOW.test(title) || (movedTo !== undefined && !movedTo.includes(options.roomName))) continue
    // In case the filter is ever ignored
    if (!calendar.get('location')?.startsWith(options.roomName)) continue

    const place = heading.closest('a').next()
    const hasTime = CLOCK.test(place.find('p').first().text())
    const startsAt = fromZonedTime(`${date}T${hasTime ? `${start[4]}:${start[5]}` : PLACEHOLDER_TIME}:00`, options.timezone)
    const over = hasTime ? startsAt : fromZonedTime(`${date}T23:59:59`, options.timezone)
    if (over < options.now || startsAt > options.until) continue

    const sourceUrl = new URL(path, SITE)
    const description = calendar.get('details')?.replace(/\s*Event Details:\s*https?:\S*\s*$/, '').trim() ?? ''
    const image = row.find('img').first().attr('src')
    const ticketLink = row.find('a').toArray().find(link => /\btickets?\b/i.test($(link).text()))
    events.push({
      title,
      description: description.length >= 20 ? description : undefined,
      startsAt,
      startTimeUnknown: hasTime ? undefined : true,
      yearGiven: true,
      dateIsLocal: true,
      // No end time: the calendar link makes one up (23:55:55) when none is given
      coverCharge: row.find('p').toArray().some(p => /^free event$/i.test(squash($(p).text()))) ? 'Free' : undefined,
      ticketUrl: parseUrl($(ticketLink).attr('href'))?.href,
      sourceUrl: sourceUrl.href,
      sourceEventId: `${options.idPrefix}-berklee-${sourceUrl.pathname.split('/').filter(Boolean).at(-1)}-${date}`,
      imageUrl: image && !image.includes('placeholder.svg') ? new URL(image, SITE).href : undefined,
    })
  }
  if (rows.length > 0 && !lastDate) throw new Error('The events on the page could not be read')

  return { events, lastDate, hasNext: $('a[rel="next"]').length > 0 }
}

/**
 * Reads a room's events to the end of the window. Throws rather than return part
 * of them: the save step would cancel the saved shows left out. Exported for testing.
 */
export async function readBerkleeRoom(options: BerkleeOptions, fetchPage: (url: string) => Promise<string>): Promise<{ events: ScrapedEvent[]; pages: number }> {
  const until = formatInTimeZone(options.until, options.timezone, 'yyyy-MM-dd')
  let from = formatInTimeZone(options.now, options.timezone, 'yyyy-MM-dd')
  const events = new Map<string, ScrapedEvent>()

  for (let pages = 1; pages <= MAX_PAGES; pages++) {
    const page = parseBerkleeCalendar(await fetchPage(berkleeCalendarUrl(options.roomId, from, until)), options)
    if (pages === 1 && page.events.length === 0) throw new Error('Calendar has no events for this room')

    for (const event of page.events) {
      const id = event.sourceEventId!
      const same = events.get(id)
      if (same && same.startsAt.getTime() !== event.startsAt.getTime()) {
        // Two shows of one name on one day
        event.sourceEventId = `${id}-${formatInTimeZone(event.startsAt, options.timezone, 'HHmm')}`
      }
      events.set(event.sourceEventId!, event)
    }
    if (!page.hasNext) {
      return { events: [...events.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), pages }
    }
    if (!page.lastDate || page.lastDate <= from) throw new Error('Calendar does not move on; not saving part of it')
    // The last date again: it may go on past this page
    from = page.lastDate
  }
  throw new Error(`Calendar has more than ${MAX_PAGES} pages; not saving part of it`)
}

// Shared by the rooms, so two of them running together still wait their turn
let lastTurn: Promise<unknown> = Promise.resolve()

function fetchInTurn(url: string): Promise<string> {
  const request = lastTurn.then(() => politeFetchText(url))
  lastTurn = request.catch(() => undefined).then(() => new Promise(resolve => setTimeout(resolve, CRAWL_DELAY_MS)))
  return request
}

export abstract class BerkleeScraper implements BaseScraper {
  config: BerkleeScraperConfig

  constructor(config: BerkleeScraperConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const result = await readBerkleeRoom({
        ...this.config,
        idPrefix: this.config.id,
        now,
        unread: failedUrls,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
      }, fetchInTurn)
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
