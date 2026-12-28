import * as cheerio from 'cheerio'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Shared adapter for venues whose WordPress site lists its shows with
 * TicketWeb's plugin (tw-plugin-upcoming-event-list). Each page has 20 shows in
 * its HTML, with date, time, age, price and picture.
 */

export interface TicketWebRoom {
  url: string
  // Where in the venue it is, e.g. "Upstairs at the Middle East"
  room?: string
}

export interface TicketWebListConfig extends ScraperConfig {
  // One list for each room
  rooms: TicketWebRoom[]
}

export interface TicketWebListOptions {
  pageUrl: string
  timezone: string
  idPrefix: string
  now: Date
  // Shows after this are left out
  until: Date
  room?: string
  // Filled with the listings that could not be read
  unread?: string[]
}

const WINDOW_DAYS = 180
const MAX_PAGES = 10
// The Middle East's robots.txt asks for this long between requests
const CRAWL_DELAY_MS = 10_000
const LONGEST_DOORS_MS = 3 * 60 * 60 * 1000
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00'
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

/** "Show: 7:00PM" as 19:00 */
function clockTime(text: string): string | undefined {
  const match = text.match(/(\d{1,2}):(\d{2})\s*([ap])m/i)
  if (!match) return undefined
  const hours = (Number(match[1]) % 12) + (match[3]!.toLowerCase() === 'p' ? 12 : 0)
  return `${String(hours).padStart(2, '0')}:${match[2]}`
}

/** "Thu" and "12.31" as 2026-12-31: the next such date that falls on that weekday. */
function fullDate(weekday: string, monthAndDay: string, today: string): string | undefined {
  const match = monthAndDay.match(/^(\d{1,2})\.(\d{1,2})$/)
  const wanted = WEEKDAYS.indexOf(weekday.slice(0, 3).toLowerCase())
  if (!match || wanted < 0) return undefined
  const month = Number(match[1])
  const day = Number(match[2])
  const thisYear = Number(today.slice(0, 4))
  for (const year of [thisYear, thisYear + 1, thisYear + 2]) {
    const date = new Date(Date.UTC(year, month - 1, day))
    const iso = date.toISOString().slice(0, 10)
    // A day the year does not have rolls into the next month
    if (date.getUTCMonth() === month - 1 && date.getUTCDay() === wanted && iso >= today) return iso
  }
  return undefined
}

/**
 * The shows on one page of the list. Throws when the page has no list, or none
 * of its shows can be read: an empty answer would take the venue's saved shows
 * down. Exported for testing.
 */
export function parseTicketWebList(html: string, options: TicketWebListOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  if ($('.tw-plugin-upcoming-event-list').length === 0) throw new Error(`Page has no TicketWeb list: ${options.pageUrl}`)

  const today = formatInTimeZone(options.now, options.timezone, 'yyyy-MM-dd')
  const events: ScrapedEvent[] = []
  const sections = $('.tw-section').toArray()
  let readable = 0
  for (const element of sections) {
    const section = $(element)
    const name = clean(section.find('.tw-name').first().text())
    const ticketUrl = parseUrl(section.find('.tw-name a').first().attr('href'))
    const showId = ticketUrl?.pathname.match(/\/(\d+)\/?$/)?.[1]
    const date = fullDate(clean(section.find('.tw-day-of-week').first().text()), clean(section.find('.tw-event-date').first().text()), today)
    if (!name || !ticketUrl || !showId || !date) {
      options.unread?.push(showId ? `${options.idPrefix}-ticketweb-${showId}` : options.pageUrl)
      continue
    }
    readable++

    const time = clockTime(section.find('.tw-event-time').text())
    const startsAt = fromZonedTime(`${date}T${time ?? PLACEHOLDER_TIME}:00`, options.timezone)
    // One with no time is still listed for the rest of its day
    if ((time && startsAt < options.now) || startsAt > options.until) continue
    const doors = clockTime(section.find('.tw-event-door-time').text())
    const doorsAt = doors ? fromZonedTime(`${date}T${doors}:00`, options.timezone) : undefined
    // The plugin gives midnight for some shows with no door time set
    const early = doorsAt ? startsAt.getTime() - doorsAt.getTime() : 0

    // The save step reads a notice as the show being off
    const off = clean(section.find('.tw-buy-tix-btn').text()).match(/^(cancel|postpone)/i)?.[1]
    const notice = off ? (/^c/i.test(off) ? 'CANCELLED - ' : 'POSTPONED - ') : ''

    events.push({
      title: `${notice}${name}`,
      description: options.room ? `${options.room}.` : undefined,
      startsAt,
      startTimeUnknown: time ? undefined : true,
      dateIsLocal: true,
      doorsAt: time && early > 0 && early <= LONGEST_DOORS_MS ? doorsAt : undefined,
      ageRestriction: parseAge(section.find('.tw-age-restriction').text()),
      coverCharge: clean(section.find('.tw-price').text()) || undefined,
      ticketUrl: ticketUrl.href,
      sourceUrl: options.pageUrl,
      sourceEventId: `${options.idPrefix}-ticketweb-${showId}`,
      imageUrl: parseUrl(section.find('img.event-img').attr('src'))?.href,
    })
  }
  if (sections.length > 0 && readable === 0) throw new Error(`The shows on the page could not be read: ${options.pageUrl}`)
  return events
}

/**
 * Every page of a room's list, following "Next". Throws rather than return part
 * of it. Exported for testing.
 */
export async function fetchTicketWebPages(firstUrl: string, fetchPage: (url: string) => Promise<string>): Promise<string[]> {
  const pages: string[] = []
  let url = firstUrl
  while (pages.length < MAX_PAGES) {
    const html = await fetchPage(url)
    pages.push(html)
    const href = cheerio.load(html)('.tm-paginate a.next').attr('href')
    if (!href) return pages
    const next = new URL(href, url)
    if (next.host !== new URL(firstUrl).host) throw new Error('List goes on at another site; not saving part of it')
    url = next.href
  }
  throw new Error(`List has more than ${MAX_PAGES} pages; not saving part of it`)
}

// Shared by the venues on one site, which may run at the same time
let lastFetch: Promise<unknown> = Promise.resolve()

function fetchSlowly(url: string): Promise<string> {
  const request = lastFetch.then(() => politeFetchText(url))
  const pause = () => new Promise(resolve => setTimeout(resolve, CRAWL_DELAY_MS))
  lastFetch = request.then(pause, pause)
  return request
}

export abstract class TicketWebListScraper implements BaseScraper {
  config: TicketWebListConfig

  constructor(config: TicketWebListConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const until = new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000)
      const found = new Map<string, ScrapedEvent>()
      for (const { url, room } of this.config.rooms) {
        const before = found.size
        for (const html of await fetchTicketWebPages(url, fetchSlowly)) {
          const shows = parseTicketWebList(html, { pageUrl: url, room, timezone: this.config.timezone, idPrefix: this.config.id, now, until, unread: failedUrls })
          // A show added while the pages are read moves the last one onto the next page too
          for (const show of shows) if (!found.has(show.sourceEventId!)) found.set(show.sourceEventId!, show)
        }
        // More likely a fault on the page than a room with nothing on, so its saved shows stay
        if (found.size === before) {
          console.warn(`[${this.config.name}] No shows at ${url}`)
          failedUrls.push(url)
        }
      }
      if (found.size === 0) throw new Error('No shows found')
      events = [...found.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
