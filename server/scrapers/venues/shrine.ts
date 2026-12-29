import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { asHtml, atVenue, clean, endAfter, inWindow, linkOnPage, listedDate, ListScraper, mustHaveRead, nextDay, type ReadOptions } from '../platforms/list-scraper'

/**
 * Shrine, New York, NY. A hand-built calendar of about the next month, with up to
 * five acts a night. The times are part of each title: "8pm-9pm - Band - Jazz".
 */
export const shrineConfig: ScraperConfig = {
  id: 'shrine',
  name: 'Shrine',
  venueSlug: 'shrine',
  url: 'https://shrinenyc.com/calendar_main.php',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // "Patrons must be 21 years of age or older"
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

// The owners' restaurant next door
const NOT_A_SHOW = /\byatenga\b.*\bhappy hour\b/i
const TIMES = /^(\d{1,2})(?:[:.](\d{2}))?\s*([ap]m)?(?:\s*(?:[-–—]|to)\s*(\d{1,2})(?:[:.](\d{2}))?\s*([ap]m))?(?:\s*[-–—:]\s*|\s+)/i
// What is left when only part of the times was read: "close: Band", "& 10pm: Band", "9 - Band"
const MORE_TIMES = /^(?:(?:close|late)\s*[:–—-]\s|(?:to\b|and\b|till?\b|until\b|[&+/])\s*(?:\d|close\b|late\b)|\d{1,2}(?:[:.]\d{2})?\s*[:–—-]\s)/i
const END_WITHOUT_HALF = /^[\d:.]+\s*[ap]m[-–]\d{1,2}(?:[:.]\d{2})?\s/i
const CANCELED = /\bcancel+ed\b/i
const NOON = 12 * 60
const LONGEST = 12 * 60
const DAY = 24 * 60
// A set starting before this belongs to the night before
const NIGHT_ENDS = 6 * 60

const minutes = (hour: string, minute: string | undefined, half: string) =>
  (Number(hour) % 12 + (half.toLowerCase() === 'pm' ? 12 : 0)) * 60 + Number(minute ?? 0)
const clock = (time: number) => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`

/** The start and end in minutes past midnight, or nothing when they are in doubt. In "10-12am" the start is whichever ten o'clock is nearer. */
function readTimes(title: string): { start: number, end?: number, rest: string } | undefined {
  const match = title.match(TIMES)
  if (!match) return undefined
  const [all, hour, minute, half, endHour, endMinute, endHalf] = match
  if (!half && !endHalf) return undefined
  const end = endHour && endHalf ? minutes(endHour, endMinute, endHalf) : undefined
  const lasts = (start: number) => (end! - start + DAY) % DAY || DAY
  const start = half
    ? minutes(hour!, minute, half)
    : ['am', 'pm'].map(guess => minutes(hour!, minute, guess)).sort((a, b) => lasts(a) - lasts(b))[0]!
  // Midnight typed as "12pm"
  if (end === NOON || (start === NOON && end === undefined) || (end !== undefined && lasts(start) > LONGEST)) return undefined
  const rest = title.slice(all.length)
  if (MORE_TIMES.test(rest) || (end === undefined && END_WITHOUT_HALF.test(title))) return undefined
  return { start, end, rest }
}

export function parseShrine(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  const ids = new Set<string>()
  let readable = 0
  for (const cell of $('td:has(.dy)').toArray()) {
    const [month, day] = clean($(cell).find('.dy').first().text()).split(' ')
    const night = month && listedDate(month, Number(day), {}, options.now)
    if (!night) continue
    // An address for each night, so that one time that can not be read keeps that night's saved shows up
    const sourceUrl = `${options.pageUrl}#${night}`
    for (const link of $(cell).find('a[onclick*="popCal"]').toArray()) {
      const listed = clean($(link).text())
      if (!listed || NOT_A_SHOW.test(listed)) continue
      const times = readTimes(listed)
      if (!times?.rest) {
        if (!CANCELED.test(listed)) options.unread.push(sourceUrl)
        continue
      }
      const title = times.rest
      const name = `${options.idPrefix}-${night}-${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`
      // A second set by the same act
      const sourceEventId = ids.has(name) ? `${name}-${clock(times.start)}` : name
      ids.add(sourceEventId)
      readable++

      // Midnight means no time was given elsewhere on the site, and would put
      // the set on the next day, so it is listed a minute early
      const date = times.start > 0 && times.start < NIGHT_ENDS ? nextDay(night) : night
      const startsAt = atVenue(date, times.start === 0 ? '23:59' : clock(times.start), options.timezone)
      if (!inWindow(startsAt, options)) continue

      const number = $(link).attr('onclick')?.match(/\d+/)?.[0]
      const detail = (letter: string) => $(cell).find(`#${letter}${number}`).first().text().trim()
      const about = detail('x').split('\n').map(clean).filter(Boolean)
      events.push({
        title,
        description: about.join(' ').length >= 20 ? about.map(asHtml).join('<br>\n') : undefined,
        startsAt,
        endsAt: times.end === undefined ? undefined : endAfter(startsAt, date, clock(times.end), options.timezone),
        sourceUrl,
        sourceEventId,
        imageUrl: linkOnPage(detail('g'), options.pageUrl),
      })
    }
  }
  mustHaveRead(readable)
  return events
}

export class ShrineScraper extends ListScraper {
  protected override showsOnlyTheNext = true

  constructor() {
    super(shrineConfig, parseShrine)
  }
}
