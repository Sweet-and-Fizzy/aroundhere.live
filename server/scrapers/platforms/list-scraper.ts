import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { dateByWeekday } from '../utils/event-date'
import { parseUrl } from '../utils/links'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * The common part of a scraper that reads a venue's list of shows from one page:
 * fetching, the window of dates, and reporting. A venue adds how to read its page.
 */

const WINDOW_DAYS = 280
// Far more than any venue's list; a site that keeps offering another page is broken
const MOST_PAGES = 30
const LONGEST_DOORS_MS = 3 * 60 * 60 * 1000

export interface ReadOptions {
  pageUrl: string
  idPrefix: string
  timezone: string
  now: Date
  // Shows after this are left out
  until: Date
  // Filled with the listings that could not be read, by page address or by id
  unread: string[]
}

export type ListReader = (html: string, options: ReadOptions) => ScrapedEvent[]

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const fullName = (names: string[], start: string) => names.find(name => start.length >= 3 && name.startsWith(start.trim().toLowerCase()))

export const clean = (text: string) => text.replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim()

/** Plain text as HTML, for a description: a "<" in it is not the start of a tag. */
export const asHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** "7 pm" or "7:30PM" as 19:00 or 19:30 */
export function clockTime(text: string | undefined): string | undefined {
  const match = text?.match(/\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b/i)
  if (!match || Number(match[1]) > 12) return undefined
  return `${String((Number(match[1]) % 12) + (match[3]!.toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0')}:${match[2] ?? '00'}`
}

/**
 * "Jan" and 8 as 2027-01-08. The year is the one given, or worked out from the
 * weekday, or else the next time that day comes round.
 */
export function listedDate(month: string, day: number, given: { year?: number; weekday?: string }, now: Date): string | undefined {
  const monthName = fullName(MONTHS, month)
  if (!monthName) return undefined
  if (given.weekday !== undefined) {
    const weekday = fullName(WEEKDAYS, given.weekday)
    return weekday && dateByWeekday(weekday, monthName, day, given.year, now)
  }
  const thisYear = now.getUTCFullYear()
  for (const year of given.year ? [given.year] : [thisYear - 1, thisYear, thisYear + 1]) {
    const date = new Date(Date.UTC(year, MONTHS.indexOf(monthName), day))
    // A day the month does not have rolls into the next one
    if (date.getUTCDate() !== day) continue
    // A day of slack: it may still be yesterday at the venue
    if (given.year || date.getTime() > now.getTime() - 2 * 24 * 60 * 60 * 1000) return date.toISOString().slice(0, 10)
  }
  return undefined
}

/** A day and a clock time at the venue as a moment. */
export const atVenue = (date: string, clock: string, timezone: string) => fromZonedTime(`${date}T${clock}:00`, timezone)

/** The time doors open, when it is a sensible while before the show. */
export function doorsBefore(startsAt: Date, date: string, clock: string | undefined, timezone: string): Date | undefined {
  if (!clock) return undefined
  const doorsAt = atVenue(date, clock, timezone)
  const early = startsAt.getTime() - doorsAt.getTime()
  return early > 0 && early <= LONGEST_DOORS_MS ? doorsAt : undefined
}

/** The time a show ends, which is the next day when it is not after the start. */
export function endAfter(startsAt: Date, date: string, clock: string | undefined, timezone: string): Date | undefined {
  if (!clock) return undefined
  const sameDay = atVenue(date, clock, timezone)
  return sameDay > startsAt ? sameDay : atVenue(nextDay(date), clock, timezone)
}

/** 2027-01-31 as 2027-02-01 */
export function nextDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + 1)
  return day.toISOString().slice(0, 10)
}

export const inWindow = (startsAt: Date, options: ReadOptions) => startsAt >= options.now && startsAt <= options.until

/** A link on the page as a full web address. */
export function linkOnPage(href: string | undefined, pageUrl: string): string | undefined {
  if (!href?.trim()) return undefined
  try {
    return parseUrl(new URL(href.trim(), pageUrl).href)?.href
  } catch {
    return undefined
  }
}

/** An empty answer would take every saved show down, so a page with nothing readable is an error. */
export function mustHaveRead(readable: number, what = 'shows'): void {
  if (readable === 0) throw new Error(`No ${what} on the page could be read`)
}

export abstract class ListScraper implements BaseScraper {
  config: ScraperConfig

  /** The pages to read, most often just the one. */
  protected pages: string[]

  /** The page gives only the next few shows, so later saved ones are not missing from it. */
  protected showsOnlyTheNext = false

  /** The list ended sooner than expected, so what comes later may only be unread. */
  protected endedEarly = false

  protected constructor(config: ScraperConfig, private read: ListReader, pages?: string[]) {
    this.config = config
    this.pages = pages ?? [config.url]
  }

  /** The page after this one, for a list that is split over several. */
  protected nextPage(_html: string, _options: ReadOptions): string | undefined {
    return undefined
  }

  /** A page the site may fail to give. The list then ends there, and later saved shows are left alone. */
  protected mayBeMissing(_pageUrl: string): boolean {
    return false
  }

  /** The page's text, or nothing when one that may be missing failed twice. */
  private async fetchPage(pageUrl: string): Promise<string | undefined> {
    if (!this.mayBeMissing(pageUrl)) return politeFetchText(pageUrl)
    try {
      return await politeFetchText(pageUrl).catch(() => politeFetchText(pageUrl))
    } catch (error) {
      console.warn(`[${this.config.name}] List read only as far as this:`, error instanceof Error ? error.message : error)
      return undefined
    }
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    this.endedEarly = false
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const found = new Map<string, ScrapedEvent>()
      const waiting = [...this.pages]
      const read = new Set<string>()
      for (let pageUrl = waiting.shift(); pageUrl; pageUrl = waiting.shift()) {
        if (read.has(pageUrl)) continue
        if (read.size >= MOST_PAGES) throw new Error(`The list goes on past ${MOST_PAGES} pages`)
        read.add(pageUrl)
        const html = await this.fetchPage(pageUrl)
        if (html === undefined) {
          this.endedEarly = true
          break
        }
        const options: ReadOptions = {
          pageUrl,
          idPrefix: this.config.id,
          timezone: this.config.timezone,
          now,
          until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
          unread: failedUrls,
        }
        const next = this.nextPage(html, options)
        if (next) waiting.unshift(next)
        for (const show of this.read(html, options)) if (!found.has(show.sourceEventId!)) found.set(show.sourceEventId!, show)
      }
      events = [...found.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      events = []
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return {
      success: errors.length === 0,
      events,
      errors,
      failedUrls,
      listedThrough: this.showsOnlyTheNext || this.endedEarly ? events.at(-1)?.startsAt : undefined,
      scrapedAt: new Date(),
      duration: Date.now() - startTime,
    }
  }
}
