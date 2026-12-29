import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { atVenue, clean, clockTime, endAfter, inWindow, linkOnPage, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/**
 * LunÀtico, Brooklyn, NY. A Squarespace page with two rows of coming shows: a
 * short one with no times, then about two weeks of shows with them.
 */
export const lunaticoConfig: ScraperConfig = {
  id: 'lunatico',
  name: 'LunÀtico',
  venueSlug: 'lunatico',
  url: 'https://www.barlunatico.com/music',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The bar says it is not a 21-and-over place
  defaultAgeRestriction: 'ALL_AGES',
}

// The bar posts nights with no show as listings
const NO_SHOW = /^closed\b|\bclosed (?:for|on|to|tonight|today)\b|\bprivate (?:event|party)\b/i
const NOTE = /\*{2,}([^*<]*)\*{2,}(\s*<br\s*\/?>)?/g
const DINNER_MENU = /\bhas a full dinner\b/i
const PRICE = String.raw`(\$\d+(?:\.\d{2})?(?:\s*[-–]\s*\$?\d+(?:\.\d{2})?)?)`
// Only a note that says nothing else
const DONATION = new RegExp(String.raw`^\s*(?:${PRICE}\s*(?:\(cash\))?\s*suggested donation|suggested donation:?\s*${PRICE})\s*$`, 'i')

/** The text without the notes on every show: the donation, given as the price instead, and the dinner menu. */
function readExcerpt(html: string): { text: string, coverCharge?: string } {
  let coverCharge: string | undefined
  const text = html.replace(NOTE, (_, note: string, lineBreak = '') => {
    if (DINNER_MENU.test(note)) return ''
    const donation = note.match(DONATION)
    const price = donation?.[1] ?? donation?.[2]
    if (price) {
      coverCharge = `${price} suggested donation`
      return ''
    }
    return note.replace(/\bTWO SETS\b/, 'Two sets') + lineBreak
  })
  return { text: text.replace(/\*{2,}/g, '').trim(), coverCharge }
}

export function parseLunatico(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  const timed = new Set<string>()
  const missing = new Set<string>()

  for (const element of $('.summary-item-record-type-event').toArray()) {
    const listing = $(element)
    const link = listing.find('.summary-title-link').first()
    const title = clean(link.text())
    const sourceUrl = linkOnPage(link.attr('href'), options.pageUrl)
    if (!sourceUrl || timed.has(sourceUrl)) continue

    const [, month, day, year] = clean(listing.find('.summary-metadata-item--date').first().text()).match(/^([a-z]+) (\d{1,2}), (\d{4})$/i) ?? []
    const date = month && listedDate(month, Number(day), { year: Number(year) }, options.now)
    const [starts, ends] = clean(listing.find('.event-time-12hr').first().text()).split(/\s*[–-]\s*/)
    const clock = clockTime(starts)
    if (!title || !date || !clock) {
      missing.add(sourceUrl)
      continue
    }
    timed.add(sourceUrl)
    const startsAt = atVenue(date, clock, options.timezone)
    if (NO_SHOW.test(title) || !inWindow(startsAt, options)) continue

    const { text, coverCharge } = readExcerpt(listing.find('.summary-excerpt').first().html() ?? '')
    events.push({
      title,
      description: clean(cheerio.load(text).text()).length >= 20 ? text : undefined,
      startsAt,
      endsAt: endAfter(startsAt, date, clockTime(ends), options.timezone),
      yearGiven: true,
      coverCharge,
      sourceUrl,
      sourceEventId: `${options.idPrefix}-sq-${new URL(sourceUrl).pathname.slice(1)}`,
      imageUrl: linkOnPage(listing.find('.summary-thumbnail-image').attr('data-image'), options.pageUrl),
    })
  }
  options.unread.push(...[...missing].filter(url => !timed.has(url)))
  mustHaveRead(timed.size)
  return events
}

export class LunaticoScraper extends ListScraper {
  protected override showsOnlyTheNext = true

  constructor() {
    super(lunaticoConfig, parseLunatico)
  }
}
