import * as cheerio from 'cheerio'
import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { statedAge } from '../utils/ages'
import { isTicketHost, parseUrl } from '../utils/links'
import { pageLines } from '../utils/page-times'
import { priceRange } from '../utils/price'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Shared adapter for Squarespace events pages. The page lists every upcoming
 * event in its HTML, with date, times, picture and text, so one request reads a
 * venue. Squarespace asks robots not to use its ?format=json view, so this
 * reads the page people see.
 *
 * platforms/squarespace.ts is the older adapter, which opens each event's page
 * in a browser.
 */

export interface SquarespaceListConfig extends ScraperConfig {
  // Listings the venue posts that are not events
  skipTitle?: RegExp
  // Takes out what a venue adds to its titles, such as the room and the time
  cleanTitle?: (title: string) => string
  // The venue files its events by kind of music, not by room or series
  categoriesAreGenres?: boolean
}

export interface SquarespaceListOptions extends Pick<SquarespaceListConfig, 'skipTitle' | 'cleanTitle' | 'categoriesAreGenres'> {
  pageUrl: string
  timezone: string
  idPrefix: string
  now: Date
  // Events after this are left out
  until: Date
  // Filled with the listings that could not be read
  unread?: string[]
}

const WINDOW_DAYS = 180
// Squarespace puts at most this many events on the page
const PAGE_SIZE = 30
const CLOCK = /(\d{1,2}):(\d{2})\s*([ap]m)/gi
const DATE = /^\d{4}-\d{2}-\d{2}$/
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00'

/** "7:30 PM" as 19:30 */
function clockTimes(text: string): string[] {
  return [...text.matchAll(CLOCK)].map(([, hours, minutes, half]) =>
    `${String((Number(hours) % 12) + (half!.toLowerCase() === 'pm' ? 12 : 0)).padStart(2, '0')}:${minutes}`)
}

/** "$15 / $10 students" from "$15 / $10 students / 7pm doors" */
function findCover(lines: string[]): string | undefined {
  for (const line of lines) {
    if (/\bno cover\b/i.test(line)) return 'No cover'
    if (!/\$\d/.test(line) || /\bpriz|\bgift card|\bminimum\b/i.test(line)) continue
    const priced = line.split(/\s+[/·]\s+|\s*\|\s*/).filter(part => part.includes('$')).join(' / ').replace(/^[^\w$]+/, '')
    // Of a sentence, only the prices are given
    if (priced.length <= 60 && !/\b(?:is|are|starts?)\b/i.test(priced)) return priced
    const range = priceRange([...priced.matchAll(/\$(\d+(?:\.\d{2})?)/g)].map(match => Number(match[1])))
    return range && /\bdonation\b/i.test(priced) ? `${range} suggested donation` : range
  }
  return undefined
}

/**
 * The upcoming events on a Squarespace events page. Throws when the page has no
 * events list, or none of its listings can be read: an empty answer would take
 * the venue's saved shows down. Exported for testing.
 */
export function parseSquarespaceList(html: string, options: SquarespaceListOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  if ($('.eventlist').length === 0) throw new Error('Page has no events list')

  const events: ScrapedEvent[] = []
  const listings = $('.eventlist-event--upcoming').toArray()
  let readable = 0
  for (const element of listings) {
    const listing = $(element)
    const link = listing.find('.eventlist-title-link').first()
    const title = link.text().replace(/\s+/g, ' ').trim()
    const path = link.attr('href')
    const dates = listing.find('time.event-date').toArray().map(date => $(date).attr('datetime') ?? '').filter(date => DATE.test(date))
    if (!title || !path || dates.length === 0) {
      if (path) options.unread?.push(new URL(path, options.pageUrl).href)
      continue
    }
    readable++
    if (options.skipTitle?.test(title)) continue

    const times = clockTimes(listing.find('.eventlist-meta').text())
    const startsAt = fromZonedTime(`${dates[0]}T${times[0] ?? PLACEHOLDER_TIME}:00`, options.timezone)
    // One with no time is still listed for the rest of its day
    const over = times.length > 0 ? startsAt : fromZonedTime(`${dates[0]}T23:59:59`, options.timezone)
    if (over < options.now || startsAt > options.until) continue
    const endsAt = times.length > 1 ? fromZonedTime(`${dates.at(-1)}T${times.at(-1)}:00`, options.timezone) : undefined

    const body = listing.find('.eventlist-description, .eventlist-excerpt').first()
    body.find('style, script').remove()
    const text = body.html()?.trim() ?? ''
    const lines = text ? pageLines(text) : []
    const ticketUrl = body.find('a[href]').toArray()
      .map(a => parseUrl($(a).attr('href')))
      .find(url => url && isTicketHost(url))?.href
    const image = parseUrl(listing.find('.eventlist-thumbnail').attr('data-image'))
    const genres = options.categoriesAreGenres
      ? listing.find('.eventlist-cats a').toArray().map(a => $(a).text().trim()).filter(Boolean)
      : []
    const sourceUrl = new URL(path, options.pageUrl)

    events.push({
      title: options.cleanTitle?.(title) || title,
      description: lines.join(' ').length >= 20 ? text : undefined,
      startsAt,
      startTimeUnknown: times.length === 0 ? true : undefined,
      yearGiven: true,
      dateIsLocal: true,
      endsAt: endsAt && endsAt > startsAt ? endsAt : undefined,
      ageRestriction: statedAge(lines.join('\n')),
      coverCharge: findCover(lines),
      ticketUrl,
      sourceUrl: sourceUrl.href,
      // Each date of a series has its own address
      sourceEventId: `${options.idPrefix}-sq-${sourceUrl.pathname.replace(/^\/+/, '')}`,
      imageUrl: image?.href,
      genres: genres.length > 0 ? genres : undefined,
    })
  }
  if (listings.length > 0 && readable === 0) throw new Error('The events on the page could not be read')

  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

export abstract class SquarespaceListScraper implements BaseScraper {
  config: SquarespaceListConfig

  constructor(config: SquarespaceListConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    let listedThrough: Date | undefined
    try {
      const now = new Date()
      const html = await politeFetchText(this.config.url)
      events = parseSquarespaceList(html, {
        ...this.config,
        pageUrl: this.config.url,
        idPrefix: this.config.id,
        now,
        unread: failedUrls,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
      })
      // A full page may leave later events out, and those are not canceled
      if ((html.match(/\beventlist-event--upcoming\b/g) ?? []).length >= PAGE_SIZE) listedThrough = events.at(-1)?.startsAt
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, listedThrough, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
