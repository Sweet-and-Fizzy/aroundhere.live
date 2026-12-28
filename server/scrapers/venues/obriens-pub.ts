import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { decodeHtmlEntities } from '../../utils/html'
import { statedAge } from '../utils/ages'
import { dateByWeekday } from '../utils/event-date'
import { findStartTime, pageLines } from '../utils/page-times'
import { politeFetchJson } from '../utils/polite-fetch'

/**
 * O'Brien's Pub, Allston, Boston, MA. WordPress with WooCommerce: each show is a
 * product, and the shop's public list has them all, with prices, in one request.
 */

export const obriensPubConfig: ScraperConfig = {
  id: 'obriens-pub',
  name: 'O\'Brien\'s Pub',
  venueSlug: 'obriens-pub',
  url: 'https://obrienspubboston.com/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No default age: some shows are 18+ and some 21+, and each listing says which
}

const WINDOW_DAYS = 180
// The most the shop gives at once, and about three times what the pub lists
const MOST_SHOWS = 100
const LIST_URL = `https://obrienspubboston.com/wp-json/wc/store/v1/products?per_page=${MOST_SHOWS}`
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00'

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
// "Friday, January 8th, 2027"; the nearest shows leave the year off
const DATE = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d{2})\\b)?`, 'i')
const TIME = /\d{1,2}(?::\d{2})?\s*(?:[ap]m)?(?:\s*[-–]\s*\d{1,2}(?::\d{2})?)?\s*[ap]m/gi

interface ShopProduct {
  id?: number
  name?: string
  sku?: string
  permalink?: string
  short_description?: string
  prices?: { price?: string; currency_minor_unit?: number; currency_prefix?: string }
  images?: Array<{ src?: string }>
  categories?: Array<{ name?: string }>
}

export interface ObriensOptions {
  timezone: string
  idPrefix: string
  now: Date
  // Shows after this are left out
  until: Date
  // Filled with the listings that could not be read
  unread?: string[]
}

function price(product: ShopProduct): string | undefined {
  const units = product.prices?.currency_minor_unit ?? 2
  const amount = Number(product.prices?.price) / 10 ** units
  return amount > 0 ? `${product.prices?.currency_prefix ?? '$'}${amount.toFixed(units)}` : undefined
}

/** The show's date, and whether the shop gave the year. */
function showDate(text: string, sku: string | undefined, today: string, now: Date): { date: string; yearGiven: boolean } | undefined {
  const match = text.match(DATE)
  if (!match) return undefined
  const month = String(MONTHS.indexOf(match[1]!.toLowerCase()) + 1).padStart(2, '0')
  const monthAndDay = `${month}-${match[2]!.padStart(2, '0')}`
  // Stock numbers are the date, "20261231", now and then mistyped
  const stock = sku?.match(/^(20\d{2})(\d{2})(\d{2})(?!\d)/)
  const stockYear = stock && `${stock[2]}-${stock[3]}` === monthAndDay ? stock[1] : undefined
  const weekday = text.slice(0, match.index).match(/\b((?:sun|mon|tues|wednes|thurs|fri|satur)day)\W*$/i)?.[1]
  // A weekday settles it where the stock number has last year's
  const byWeekday = !match[3] && weekday ? dateByWeekday(weekday, match[1]!, Number(match[2]), undefined, now) : undefined
  if (byWeekday) return { date: byWeekday, yearGiven: byWeekday.startsWith(stockYear ?? 'none') }
  const year = match[3] ?? stockYear
  if (year) return { date: `${year}-${monthAndDay}`, yearGiven: true }
  const thisYear = Number(today.slice(0, 4))
  return { date: `${monthAndDay >= today.slice(5) ? thisYear : thisYear + 1}-${monthAndDay}`, yearGiven: false }
}

/**
 * The shows in the shop's list. Throws when it is not a list, has no show that
 * can be read, or may go on past one page. Exported for testing.
 */
export function parseObriensShows(body: unknown, options: ObriensOptions): ScrapedEvent[] {
  if (!Array.isArray(body)) throw new Error('The shop gave no list of shows')
  if (body.length >= MOST_SHOWS) throw new Error('The shop has more shows than one page holds; not saving part of them')

  const today = formatInTimeZone(options.now, options.timezone, 'yyyy-MM-dd')
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const product of body as ShopProduct[]) {
    const title = decodeHtmlEntities(product.name ?? '').replace(/\s+/g, ' ').trim()
    const lines = pageLines(product.short_description ?? '')
    const text = lines.join('. ')
    const when = showDate(text, product.sku, today, options.now)
    if (!product.id || !title || !product.permalink || !when) {
      if (product.permalink) options.unread?.push(product.permalink)
      continue
    }

    // The label is what tells the reader of times that this is one
    const times = text.match(TIME) ?? []
    const start = times[0] ? findStartTime([`Show ${times[0]}`]) : null
    const clock = start ? `${String(start.hours).padStart(2, '0')}:${String(start.minutes).padStart(2, '0')}` : PLACEHOLDER_TIME
    const startsAt = fromZonedTime(`${when.date}T${clock}:00`, options.timezone)
    if (isNaN(startsAt.getTime())) {
      options.unread?.push(product.permalink)
      continue
    }
    readable++
    // One with no time is still listed for the rest of its day
    if ((start ? startsAt < options.now : when.date < today) || startsAt > options.until) continue

    const genres = (product.categories ?? []).map(category => decodeHtmlEntities(category.name ?? '').trim()).filter(name => name && !/^matinee$/i.test(name))
    events.push({
      title,
      // A matinee and a night show are sold as one, so the text has to give both times
      description: times.length > 1 ? text : undefined,
      startsAt,
      startTimeUnknown: start ? undefined : true,
      yearGiven: when.yearGiven || undefined,
      dateIsLocal: true,
      ageRestriction: statedAge(text),
      coverCharge: price(product),
      // Tickets are sold on the show's own page
      ticketUrl: product.permalink,
      sourceUrl: product.permalink,
      sourceEventId: `${options.idPrefix}-wc-${product.id}`,
      imageUrl: product.images?.[0]?.src,
      genres: genres.length > 0 ? genres : undefined,
    })
  }
  if (readable === 0) throw new Error('The shows in the shop could not be read')
  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

export class ObriensPubScraper implements BaseScraper {
  config = obriensPubConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      events = parseObriensShows(await politeFetchJson(LIST_URL), {
        timezone: this.config.timezone,
        idPrefix: this.config.id,
        now,
        unread: failedUrls,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
      })
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
