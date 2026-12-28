import * as cheerio from 'cheerio'
import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { statedAge } from '../utils/ages'
import { detailPages } from '../utils/detail-pages'
import { parseUrl } from '../utils/links'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Infinity Music Hall has two halls in Connecticut, Hartford and Norfolk, on one
 * site. The events page lists every show at both and marks each with its hall.
 * Each hall is a venue with its own scraper, and takes only its own shows.
 */

export type InfinityHall = 'hartford' | 'norfolk'

export interface InfinityScraperConfig extends ScraperConfig {
  hall: InfinityHall
}

export interface InfinityOptions {
  hall: InfinityHall
  idPrefix: string
  timezone: string
  now: Date
  // Shows after this are left out
  until: Date
  // Filled with the listings that could not be read
  unread?: string[]
}

const SITE = 'https://www.infinityhall.com'
export const INFINITY_LIST_URL = `${SITE}/Events/`
const WINDOW_DAYS = 280
// Shows the same people put on at other places
const OTHER_PLACES = /^(?:branford|middlefield|infinitypresents)$/i
// About selling tickets, not about the show
const SALES_NOTE = /\s*\*\s*(?:low ticket alert|new date|just added|on sale now)\s*\*/gi
const LISTED_DAY = /^(\d{1,2})-(\d{1,2})-(\d{4})$/
const CLOCK = /(\d{1,2})(?::(\d{2}))?\s*([ap])m/i

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
const onSite = (path: string | undefined) => path?.startsWith('/') ? parseUrl(`${SITE}${path}`)?.href : parseUrl(path)?.href

function clockTime(text: string): string | undefined {
  const match = text.match(CLOCK)
  if (!match) return undefined
  return `${String((Number(match[1]) % 12) + (match[3]!.toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0')}:${match[2] ?? '00'}`
}

/**
 * One hall's upcoming shows, from the list. Throws when there is no list or none
 * of it can be read. Exported for testing.
 */
export function parseInfinityList(html: string, options: InfinityOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  // The month calendar below the list has articles too, with dates written another way
  const listings = $('article').toArray().filter(element =>
    $(element).find('a.details').length > 0 || LISTED_DAY.test($(element).find('time').first().attr('datetime') ?? ''))
  if (listings.length === 0) throw new Error('Page has no list of shows')

  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of listings) {
    const listing = $(element)
    const path = listing.find('a.details, a[href*="/Events/"]').first().attr('href')
    const sourceUrl = onSite(path)
    const place = listing.find('a[class] > span').first().parent().attr('class')?.trim().toLowerCase() ?? ''
    if (OTHER_PLACES.test(place)) continue

    const title = clean(listing.find('h1').first().text()).replace(SALES_NOTE, '').trim()
    const time = listing.find('time').first()
    const day = time.attr('datetime')?.match(LISTED_DAY)
    const clock = clockTime(time.text())
    const slug = path?.match(/\/Events\/([^/?#]+)/i)?.[1]
    if (!sourceUrl || !slug || !title || !day || !clock || (place !== 'hartford' && place !== 'norfolk')) {
      if (sourceUrl) options.unread?.push(sourceUrl)
      continue
    }
    readable++
    if (place !== options.hall) continue

    const startsAt = fromZonedTime(`${day[3]}-${day[1]!.padStart(2, '0')}-${day[2]!.padStart(2, '0')}T${clock}:00`, options.timezone)
    if (isNaN(startsAt.getTime())) {
      options.unread?.push(sourceUrl)
      continue
    }
    if (startsAt < options.now || startsAt > options.until) continue

    const tickets = listing.find('a.button').toArray().find(link => /buy\s+tickets/i.test(clean($(link).text())))
    events.push({
      title,
      startsAt,
      yearGiven: true,
      dateIsLocal: true,
      ticketUrl: onSite($(tickets).attr('href')),
      sourceUrl,
      sourceEventId: `${options.idPrefix}-${slug.toLowerCase()}`,
      imageUrl: onSite(listing.find('img').first().attr('src')),
    })
  }
  if (readable === 0) throw new Error('The shows in the list could not be read')
  return events
}

/** A show with what its own page adds. Throws when it is not a show's page. Exported for testing. */
export function withInfinityDetails(event: ScrapedEvent, html: string, timezone: string): ScrapedEvent {
  const $ = cheerio.load(html)
  const overview = $('.showOverview').first()
  if (overview.length === 0) throw new Error(`Page has no show: ${event.sourceUrl}`)

  const doors = clean(overview.text()).match(/Doors:\s*(\d{1,2}(?::\d{2})?\s*[ap]m)/i)?.[1]
  const doorsClock = doors && clockTime(doors)
  const day = event.startsAt.toLocaleDateString('en-CA', { timeZone: timezone })
  const doorsAt = doorsClock ? fromZonedTime(`${day}T${doorsClock}:00`, timezone) : undefined

  const genre = overview.find('section').filter((_, section) => /^genre$/i.test(clean($(section).find('h1').text()))).first()
  genre.find('h1').remove()
  const genres = clean(genre.text()).split('/').map(clean).filter(Boolean)
  const imageUrl = onSite($('#mainImage').attr('src')) ?? event.imageUrl

  const body = overview.parent()
  body.find('.backToCalendar, .showOverview, .connect, .videoWrapper, .shareIcons, iframe, script, style, hr').remove()
  body.children('h1').remove()
  body.children('h3').filter((_, heading) => /^videos?:?$/i.test(clean($(heading).text()))).remove()
  const text = clean(body.children().not('h2, h3').text())

  return {
    ...event,
    description: text.length >= 20 ? body.html()?.trim() : undefined,
    doorsAt: doorsAt && doorsAt < event.startsAt ? doorsAt : undefined,
    genres: genres.length > 0 ? genres : undefined,
    imageUrl,
    ageRestriction: statedAge(text),
  }
}

/** One hall's shows, each with its own page read. Exported for testing. */
export async function readInfinityHall(options: InfinityOptions, list: string, readPage: (url: string) => Promise<string>): Promise<ScrapedEvent[]> {
  const events: ScrapedEvent[] = []
  for (const event of parseInfinityList(list, options)) {
    try {
      events.push(withInfinityDetails(event, await readPage(event.sourceUrl), options.timezone))
    } catch (error) {
      // The list has all that a show needs but a picture of any size
      console.error(`[${options.idPrefix}] ${event.title}:`, error instanceof Error ? error.message : error)
      events.push({ ...event, detailsUnread: true, imageUrl: undefined })
    }
  }
  return events
}

export abstract class InfinityHallScraper implements BaseScraper {
  config: InfinityScraperConfig

  constructor(config: InfinityScraperConfig) {
    this.config = config
  }

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      events = await readInfinityHall({
        hall: this.config.hall,
        idPrefix: this.config.id,
        timezone: this.config.timezone,
        now,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
        unread: failedUrls,
      }, await politeFetchText(INFINITY_LIST_URL), detailPages(SITE))
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
