import * as cheerio from 'cheerio'
import { slugify } from '../../utils/html'
import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseUrl } from '../utils/links'
import { politeFetchText } from '../utils/polite-fetch'
import { dateByWeekday } from '../utils/event-date'

/**
 * Sally O'Brien's, Somerville, MA. A page typed by hand: "Saturday January 2
 * 730pm", then the band, sometimes with a price, then a picture. The year is
 * never given, so it is worked out from the weekday.
 */

export const sallyObriensConfig: ScraperConfig = {
  id: 'sally-obriens',
  name: 'Sally O\'Brien\'s',
  venueSlug: 'sally-obriens',
  url: 'https://www.sallyobriensbar.com/music/',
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
// However it is typed: a weekday and a number, or a month and a number near the start
const DATED = /^(?:sun|mon|tues|wednes|thurs|fri|satur)day\b.*\d|^(?:\w+[.,]? )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b/i
const DATE_LINE = /^(\w+day),? ([a-z]+) (\d{1,2})(?: (\d{1,2}?):?(\d{2})? ?([ap])m)?$/i
const COVER_LINE = /^(?:free show|no[ -]cover)\b/i

interface Listing { line: string; lines: string[]; imageUrl?: string }

function readListings(html: string): Listing[] {
  const $ = cheerio.load(html)
  $('main br').replaceWith('\n')
  const listings: Listing[] = []
  for (const paragraph of $('main p').toArray()) {
    for (const raw of $(paragraph).text().split('\n')) {
      const line = raw.replace(/\s+/g, ' ').trim()
      if (DATED.test(line)) listings.push({ line, lines: [] })
      else if (line && !/^\W*followed by\W*$/i.test(line)) listings.at(-1)?.lines.push(line)
    }
    const listing = listings.at(-1)
    if (listing) listing.imageUrl ??= parseUrl($(paragraph).find('img').attr('src'))?.href
  }
  return listings
}

/**
 * The shows on the music page, and the date lines that could not be placed.
 * Throws when it finds no dates. Exported for testing.
 */
export function parseSallyPage(html: string, options: { now: Date; until: Date }): { events: ScrapedEvent[]; unread: string[] } {
  const { timezone, id, url } = sallyObriensConfig
  const listings = readListings(html)
  if (listings.length === 0) throw new Error('Page has no dated shows')

  const events: ScrapedEvent[] = []
  const unread: string[] = []
  for (const { line, lines, imageUrl } of listings) {
    const [, weekday, month, day, hours, minutes = '00', half] = line.match(DATE_LINE) ?? []
    const date = weekday && dateByWeekday(weekday, month!, Number(day), undefined, options.now)
    const [first = '', ...rest] = lines
    const [, name = '', price] = first.match(/^(.*?)\s*(\$\d+)?$/) ?? []
    if (!date || !name || Number(hours) > 12 || Number(minutes) > 59) {
      unread.push(line)
      continue
    }
    if (/\bclosed\b|\bprivate (?:event|party)\b/i.test(name)) continue
    // "Merry Christmas" on a day with no show
    if (!hours && /^(?:merry|happy)\b/i.test(name)) continue

    const time = hours ? `${String((Number(hours) % 12) + (half!.toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0')}:${minutes}` : undefined
    const startsAt = fromZonedTime(`${date}T${time ?? PLACEHOLDER_TIME}:00`, timezone)
    // One with no time is still listed for the rest of its day
    const over = time ? startsAt : fromZonedTime(`${date}T23:59:59`, timezone)
    if (over < options.now || startsAt > options.until) continue

    const cover = rest.find(text => COVER_LINE.test(text))
    events.push({
      title: name,
      description: rest.filter(text => text !== cover).join(' ') || undefined,
      startsAt,
      startTimeUnknown: time ? undefined : true,
      dateIsLocal: true,
      coverCharge: price ?? (cover && (/^free/i.test(cover) ? 'Free' : 'No cover')),
      sourceUrl: url,
      // With the name, so a new band in the slot does not get the old one's cover
      sourceEventId: [id, date, time?.replace(':', ''), slugify(name)].filter(Boolean).join('-'),
      imageUrl,
    })
  }
  return { events: events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), unread }
}

export class SallyObriensScraper implements BaseScraper {
  config = sallyObriensConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const page = parseSallyPage(await politeFetchText(this.config.url), { now, until: new Date(now.getTime() + WINDOW_DAYS * DAY_MS) })
      if (page.unread.length > 0) {
        if (page.events.length === 0) throw new Error('None of the dates on the page could be read')
        // Every show has this page as its source, so none is canceled while a typo is there
        console.warn(`[${this.config.name}] Could not place: ${page.unread.join('; ')}`)
        failedUrls.push(this.config.url)
      }
      events = page.events
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
