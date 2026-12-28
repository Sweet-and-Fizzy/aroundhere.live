import * as cheerio from 'cheerio'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { isTicketHost, parseUrl } from '../utils/links'
import { detailPages } from '../utils/detail-pages'

/**
 * The Mad Monkfish, Cambridge, MA. A BentoBox site: the jazz schedule lists ten
 * shows a page by name, and only a show's own page has its time.
 */

export const theMadMonkfishConfig: ScraperConfig = {
  id: 'the-mad-monkfish',
  name: 'The Mad Monkfish',
  venueSlug: 'the-mad-monkfish',
  url: 'https://www.themadmonkfish.com/jazz-schedule/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No defaultAgeRestriction: a restaurant, and the site does not say
}

const DAY_MS = 24 * 60 * 60 * 1000
const WINDOW_DAYS = 180
const MAX_LIST_PAGES = 10
const MAX_EVENT_PAGES = 90
const NOT_A_SHOW = /\bclosed\b|\bprivate (?:event|party)\b|\bno (?:live )?(?:music|jazz)\b/i
// Opens most pages, ahead of anything about the show
const BOOKING_LINE = /^(?:get tickets here|make reservations for the jazz baroness room)\b.{0,150}$/is
const WHEN = /([A-Z][a-z]+ \d{1,2}, \d{4} \d{1,2}:\d{2} [AP]M)(?: until ([A-Z][a-z]+ \d{1,2}, \d{4} \d{1,2}:\d{2} [AP]M))?/

export interface MonkfishCard { url: string; title: string }

/** One page of the schedule, and the address of the next. Exported for testing. */
export function parseMonkfishList(html: string, pageUrl: string): { cards: MonkfishCard[]; next?: string } {
  const $ = cheerio.load(html)
  const list = $('[data-paginator-id="events"]')
  if (list.length === 0) throw new Error('Page has no events list')
  const cards = list.find('a.card__btn[href]').toArray().map(card => ({
    url: new URL($(card).attr('href')!, pageUrl).href,
    title: $(card).find('.card__heading').text().replace(/\s+/g, ' ').trim(),
  }))
  const next = $('[data-paginator-next-url]').attr('data-paginator-next-url')
  return { cards, next: next ? new URL(next, pageUrl).href : undefined }
}

/** "1/7 Kenny Werner Trio 7pm" as "Kenny Werner Trio". Exported for testing. */
export function monkfishTitle(title: string): string {
  return title
    .replace(/^\d{1,2}\/\d{1,2}\s+/, '')
    .replace(/\s*\(?\b\d{1,2}(?::\d{2})?\s*(?:[ap]m)?\s*(?:-\s*\d{1,2}(?::\d{2})?\s*)?[ap]m\b\)?/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "January 03, 2027 12:00 AM", in the venue's time */
function readMoment(text: string): Date {
  const [, monthName, day, year, hours, minutes, half] = text.match(/^(\w+) (\d+), (\d+) (\d+):(\d+) ([AP]M)$/)!
  const month = new Date(`${monthName} 1, 2000`).getMonth() + 1
  const hour = (Number(hours) % 12) + (half === 'PM' ? 12 : 0)
  const pad = (value: string | number) => String(value).padStart(2, '0')
  return fromZonedTime(`${year}-${pad(month)}-${pad(day!)}T${pad(hour)}:${minutes}:00`, theMadMonkfishConfig.timezone)
}

function findCover(text: string): string | undefined {
  if (/\bno cover\b/i.test(text)) return 'No cover'
  // Concerts also ask for "a minimum spend of $25 per person"
  const sentence = text.split(/(?<=[.!?])\s+/).find(part => /\$\d+ per person/i.test(part) && !/\bminimum\b|\bspend/i.test(part))
  return sentence?.match(/\$\d+/)?.[0]
}

export interface MonkfishOptions {
  url: string
  // The show's name on the schedule, which starts with its date
  listed: string
  now: Date
  until: Date
}

/**
 * The show on an event page; undefined when it is outside the window. Throws when
 * its date is missing or is not the one on the schedule. Exported for testing.
 */
export function parseMonkfishEvent(html: string, options: MonkfishOptions): ScrapedEvent | undefined {
  const { timezone, id } = theMadMonkfishConfig
  const $ = cheerio.load(html)
  const [, start, end] = $('article h1').first().nextAll('p').text().match(WHEN) ?? []
  const startsAt = start ? readMoment(start) : undefined
  if (!startsAt || isNaN(startsAt.getTime())) throw new Error('Page has no date')

  // A set after midnight is listed under the night before
  const night = formatInTimeZone(new Date(startsAt.getTime() - 5 * 60 * 60 * 1000), timezone, 'M/d')
  const listedDate = options.listed.match(/^0?(\d{1,2})\/0?(\d{1,2})\s/)
  if (listedDate && ![night, formatInTimeZone(startsAt, timezone, 'M/d')].includes(`${listedDate[1]}/${listedDate[2]}`)) {
    throw new Error(`The schedule and the page give different dates: ${options.listed}, ${start}`)
  }
  if (startsAt < options.now || startsAt > options.until) return undefined

  // An end at midnight is given on the date the show began
  let endsAt = end ? readMoment(end) : undefined
  if (endsAt && endsAt <= startsAt) endsAt = end!.endsWith('12:00 AM') ? new Date(endsAt.getTime() + DAY_MS) : undefined

  const body = $('article div.container-md').last()
  // Links from earlier shows are left in the page with no words to click
  body.find('a').filter((_, a) => !$(a).text().trim() && $(a).find('img').length === 0).remove()
  const text = body.text().replace(/\s+/g, ' ').trim()
  const ticketUrl = body.find('a[href]').toArray().map(a => parseUrl($(a).attr('href'))).find(url => url && isTicketHost(url) && /\/e\//.test(url.pathname))?.href
  body.find('p').filter((_, p) => !$(p).text().trim() || BOOKING_LINE.test($(p).text().trim())).remove()
  const image = html.match(/"@type": "Event"[\s\S]*?"image": \{"url": ("(?:[^"\\]|\\.)*")/)?.[1]
  const slug = new URL(options.url).pathname.split('/').filter(Boolean).at(-1)

  return {
    title: monkfishTitle(options.listed),
    description: body.text().trim() ? body.html()!.trim() : undefined,
    startsAt,
    yearGiven: true,
    dateIsLocal: true,
    endsAt,
    coverCharge: findCover(text),
    ticketUrl,
    sourceUrl: options.url,
    // Addresses are made from the day and month, so one may come back next year
    sourceEventId: `${id}-${slug}-${formatInTimeZone(startsAt, timezone, 'yyyy-MM-dd')}`,
    imageUrl: image ? parseUrl(JSON.parse(image) as string)?.href : undefined,
  }
}

export class TheMadMonkfishScraper implements BaseScraper {
  config = theMadMonkfishConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    const events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const until = new Date(now.getTime() + WINDOW_DAYS * DAY_MS)

      const readPage = detailPages(this.config.url)
      const cards = new Map<string, MonkfishCard>()
      const visited = new Set<string>()
      let next: string | undefined = this.config.url
      while (next) {
        if (visited.has(next) || visited.size >= MAX_LIST_PAGES) throw new Error('The schedule does not end; not saving part of it')
        visited.add(next)
        const page = parseMonkfishList(await readPage(next), next)
        for (const card of page.cards) cards.set(card.url, card)
        next = page.next
      }
      const shows = [...cards.values()].filter(card => !NOT_A_SHOW.test(card.title))
      if (shows.length === 0) throw new Error('The schedule has no shows')
      if (shows.length > MAX_EVENT_PAGES) throw new Error(`The schedule has ${shows.length} shows, more than expected; not saving part of it`)

      for (const { url, title } of shows) {
        try {
          const event = parseMonkfishEvent(await readPage(url), { url, listed: title, now, until })
          if (event) events.push(event)
        } catch (error) {
          console.warn(`[${this.config.name}] ${url}:`, error instanceof Error ? error.message : error)
          failedUrls.push(url)
        }
      }
      if (failedUrls.length === shows.length) throw new Error('None of the event pages could be read')
      console.log(`[${this.config.name}] Scraped ${events.length} events from ${visited.size} list and ${shows.length} event pages`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
