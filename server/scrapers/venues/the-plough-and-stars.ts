import { TextDecoder } from 'node:util'
import * as cheerio from 'cheerio'
import { slugify } from '../../utils/html'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { findStartTime } from '../utils/page-times'
import { politeFetch } from '../utils/polite-fetch'

/**
 * The Plough and Stars, Cambridge, MA. The pub's own calendar, one plain HTML
 * page a month: a time, a name and sometimes a note for each show.
 */

export const thePloughAndStarsConfig: ScraperConfig = {
  id: 'the-plough-and-stars',
  name: 'The Plough and Stars',
  venueSlug: 'the-plough-and-stars',
  url: 'https://calendar.ploughandstars.com/events/calendar',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The calendar does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

const DAY_MS = 24 * 60 * 60 * 1000
const WINDOW_DAYS = 180
const PLACEHOLDER_TIME = '20:00'
// Before this hour, it is not clear which night the pub means
const EARLIEST_HOUR = 6

export interface PloughOptions {
  // The month asked for, as 2027-01
  month: string
  pageUrl: string
  now: Date
  until: Date
}

/** The page does not name its encoding, and is not always UTF-8. */
export function decodePage(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Some versions of Node leave its curly quotes and dashes as control characters
    return new TextDecoder('windows-1252').decode(bytes)
      .replace(/[\u0091-\u0097]/g, mark => '‘’“”•–—'[mark.charCodeAt(0) - 0x91]!)
  }
}

/** "4-6p" as 16:00 and 18:00 */
function readTimes(text: string): { start?: string; end?: string; early: boolean } {
  const range = text.replace(/(\d)\s*([ap])\b/gi, '$1$2m')
  const clock = (part?: string) => {
    const time = part ? findStartTime([`Show ${part}`]) : null
    return time ? `${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}` : undefined
  }
  const start = clock(range)
  return { start, end: clock(range.split('-')[1]), early: Number(start?.slice(0, 2)) < EARLIEST_HOUR }
}

/**
 * One month's shows, and the names of any that could not be placed. Throws when
 * the page is not that month's calendar. Exported for testing.
 */
export function parsePloughMonth(html: string, options: PloughOptions): { events: ScrapedEvent[]; unread: string[] } {
  const { timezone, id } = thePloughAndStarsConfig
  const $ = cheerio.load(html)
  const days = $('main .day').toArray()
  const prefix = options.month.replace('-', '')
  if (days.length < 28 || !days.every(day => $(day).attr('id')?.startsWith(prefix))) {
    throw new Error(`Page is not the calendar for ${options.month}`)
  }

  const events: ScrapedEvent[] = []
  const unread: string[] = []
  for (const day of days) {
    const digits = $(day).attr('id')!
    const date = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
    for (const row of $(day).find('.row').toArray()) {
      const text = (selector: string) => $(row).find(selector).text().replace(/\s+/g, ' ').trim()
      const title = text('.event')
      if (!title || /\bclosed\b|\bprivate (?:event|party)\b/i.test(title)) continue
      const { start, end, early } = readTimes(text('.flex_item_left'))
      if (early) {
        unread.push(title)
        continue
      }

      const startsAt = fromZonedTime(`${date}T${start ?? PLACEHOLDER_TIME}:00`, timezone)
      // One with no time is still listed for the rest of its day
      const over = start ? startsAt : fromZonedTime(`${date}T23:59:59`, timezone)
      if (over < options.now || startsAt > options.until) continue
      const endsAt = end ? fromZonedTime(`${date}T${end}:00`, timezone) : undefined
      const note = text('.additional')

      events.push({
        title,
        description: note || undefined,
        startsAt,
        startTimeUnknown: start ? undefined : true,
        yearGiven: true,
        dateIsLocal: true,
        endsAt: endsAt && endsAt <= startsAt ? new Date(endsAt.getTime() + DAY_MS) : endsAt,
        coverCharge: note.match(/\$\d+/)?.[0],
        sourceUrl: options.pageUrl,
        // With the name, so a new band in the slot does not get the old one's cover
        sourceEventId: [id, digits, start?.replace(':', ''), slugify(title)].filter(Boolean).join('-'),
      })
    }
  }
  return { events: events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), unread }
}

export class ThePloughAndStarsScraper implements BaseScraper {
  config = thePloughAndStarsConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const until = new Date(now.getTime() + WINDOW_DAYS * DAY_MS)
      const lastMonth = formatInTimeZone(until, this.config.timezone, 'yyyy-MM')
      let [year, month] = formatInTimeZone(now, this.config.timezone, 'yyyy-MM').split('-').map(Number) as [number, number]
      const found: ScrapedEvent[] = []
      for (let key = ''; key < lastMonth;) {
        key = `${year}-${String(month).padStart(2, '0')}`
        const pageUrl = `${this.config.url}?month=${month}&year=${year}`
        const response = await politeFetch(pageUrl, 'text/html')
        if (!response.ok) throw new Error(`HTTP ${response.status} from ${pageUrl}`)
        const result = parsePloughMonth(decodePage(new Uint8Array(await response.arrayBuffer())), { month: key, pageUrl, now, until })
        found.push(...result.events)
        if (result.unread.length > 0) {
          console.warn(`[${this.config.name}] Could not place: ${result.unread.join('; ')}`)
          failedUrls.push(pageUrl)
        }
        if (++month > 12) [year, month] = [year + 1, 1]
      }
      if (found.length === 0) throw new Error('The calendar has no shows')
      events = found
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
