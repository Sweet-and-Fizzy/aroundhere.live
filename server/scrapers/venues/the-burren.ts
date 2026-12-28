import * as cheerio from 'cheerio'
import { slugify } from '../../utils/html'
import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { dateByWeekday } from '../utils/event-date'
import { findStartTime } from '../utils/page-times'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * The Burren, Somerville, MA. One long page, typed by hand: a heading for each
 * day, then a room, a time, a name and a line of text for each show. Prices and
 * ages are only on the ticket seller's site, which is not read.
 */

export const theBurrenConfig: ScraperConfig = {
  id: 'the-burren',
  name: 'The Burren',
  venueSlug: 'the-burren',
  url: 'https://www.burren.com/music.html',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No defaultAgeRestriction: a pub, but it also puts on family shows
}

const DAY_MS = 24 * 60 * 60 * 1000
const WINDOW_DAYS = 180

interface Listing { room: string; time: string; name: string; text: string; ticketUrl?: string; imageUrl?: string }

const hhmm = (time: { hours: number; minutes: number }) => `${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}`

/** "6pm & 8:30pm" as two shows, "2-5pm" as one with an end */
function readTimes(text: string): Array<{ start: string; end?: string }> | undefined {
  const times: Array<{ start: string; end?: string }> = []
  for (const part of text.replace(/:\s*$/, '').split(/[,&]/).map(piece => piece.trim()).filter(Boolean)) {
    const start = findStartTime([`Show ${part}`])
    // A time after midnight could be either night
    if (!start || start.hours < 6) return undefined
    const end = findStartTime([`Show ${part.split('-')[1] ?? ''}`])
    times.push({ start: hhmm(start), end: end ? hhmm(end) : undefined })
  }
  return times.length > 0 ? times : undefined
}

function readDays(html: string): Array<{ heading: string; listings: Listing[] }> {
  const $ = cheerio.load(html)
  const days: Array<{ heading: string; listings: Listing[] }> = []
  let listing: Listing | undefined
  for (const element of $('.HEADER, .Room, span.Time, span.BAND, span.Text, td.BAND img, a[href*="evt="]').toArray()) {
    const item = $(element)
    const text = item.text().replace(/\s+/g, ' ').trim()
    if (item.hasClass('HEADER')) {
      days.push({ heading: text, listings: [] })
      listing = undefined
    } else if (item.hasClass('Room')) {
      listing = { room: text.toLowerCase().replace(/^the /, ''), time: '', name: '', text: '' }
      days.at(-1)?.listings.push(listing)
    } else if (listing) {
      if (item.hasClass('Time')) listing.time += text
      else if (item.hasClass('BAND')) listing.name = `${listing.name} ${text}`.trim()
      else if (item.hasClass('Text')) listing.text = `${listing.text} ${text}`.trim()
      else if (element.tagName === 'img') listing.imageUrl ??= new URL(item.attr('src') ?? '', theBurrenConfig.url).href
      else listing.ticketUrl ??= new URL(item.attr('href')!, theBurrenConfig.url).href
    }
  }
  return days
}

/**
 * The shows on the music page, and any days or shows that could not be placed.
 * Throws when it finds no dated shows. Exported for testing.
 */
export function parseBurrenPage(html: string, options: { now: Date; until: Date }): { events: ScrapedEvent[]; unread: string[] } {
  const { timezone, id, url } = theBurrenConfig
  const events: ScrapedEvent[] = []
  const unread: string[] = []
  let dated = 0
  for (const { heading, listings } of readDays(html)) {
    const [, weekday, month, day, year] = heading.match(/^(\w+day),? (\w+) (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/i) ?? []
    const date = weekday && dateByWeekday(weekday, month!, Number(day), year ? Number(year) : undefined, options.now)
    if (!date) {
      unread.push(heading)
      continue
    }
    for (const listing of listings) {
      dated++
      // "TBD" with "Cover Band" or "COLLEGE BAND THURSDAYS! College Night!"
      const title = /^(?:TB[DA])?$/i.test(listing.name) ? listing.text.split('!')[0]!.trim() : listing.name
      if (!title || /^closed\b|\bprivate (?:event|party)\b/i.test(title)) continue
      const times = readTimes(listing.time)
      if (!times) {
        unread.push(title)
        continue
      }

      const at = (time: string) => fromZonedTime(`${date}T${time}:00`, timezone)
      const doors = findStartTime(/\bdoors\b/i.test(listing.text) ? [listing.text] : [])
      const room = listing.room.replace(/\b[a-z]/g, letter => letter.toUpperCase())
      for (const { start, end } of times) {
        const startsAt = at(start)
        if (startsAt < options.now || startsAt > options.until) continue
        const endsAt = end ? at(end) : undefined
        const doorsAt = doors ? at(hhmm(doors)) : undefined
        events.push({
          title,
          description: [listing.text.replace(/([^.!?])$/, '$1.'), `In the ${room}.`].filter(Boolean).join(' '),
          startsAt,
          yearGiven: year ? true : undefined,
          dateIsLocal: true,
          endsAt: endsAt && endsAt <= startsAt ? new Date(endsAt.getTime() + DAY_MS) : endsAt,
          doorsAt: doorsAt && doorsAt < startsAt ? doorsAt : undefined,
          coverCharge: /\bFREE\b/.test(listing.text) ? 'Free' : undefined,
          ticketUrl: listing.ticketUrl,
          sourceUrl: url,
          // With the name, so a new band in the slot does not get the old one's tickets
          sourceEventId: `${id}-${date}-${listing.room.replace(/\W+/g, '-')}-${start.replace(':', '')}-${slugify(title)}`,
          imageUrl: listing.imageUrl,
        })
      }
    }
  }
  if (dated === 0) throw new Error('Page has no dated shows')
  return { events: events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), unread }
}

export class TheBurrenScraper implements BaseScraper {
  config = theBurrenConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const page = parseBurrenPage(await politeFetchText(this.config.url), { now, until: new Date(now.getTime() + WINDOW_DAYS * DAY_MS) })
      events = page.events
      if (page.unread.length > 0) {
        // Every show has this page as its source, so none is canceled while a typo is there
        console.warn(`[${this.config.name}] Could not place: ${page.unread.join('; ')}`)
        failedUrls.push(this.config.url)
      }
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
