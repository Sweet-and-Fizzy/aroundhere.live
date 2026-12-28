import * as cheerio from 'cheerio'
import { fromZonedTime } from 'date-fns-tz'
import { decodeHtmlEntities } from '../../utils/html'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseUrl } from '../utils/links'
import { detailPages } from '../utils/detail-pages'
import { politeFetchJson, politeFetchText } from '../utils/polite-fetch'

/**
 * The Platform, Cambridge, MA (Kendall Square), home of Global Arts Live. Its
 * event list is filled in by a keyed search service, which this does not use.
 * WordPress's own public lists give the same shows: "performance" has each date
 * and time, in its title, and "production" the show and its page. Text, picture
 * and ticket links come from the show's page.
 */

export const thePlatformConfig: ScraperConfig = {
  id: 'the-platform',
  name: 'The Platform',
  venueSlug: 'the-platform',
  url: 'https://www.theplatformkendall.org/event-listing/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const API = 'https://www.theplatformkendall.org/wp-json/wp/v2'
const WINDOW_DAYS = 180
const PER_PAGE = 100
const MAX_PAGES = 5
// The site asks for ten seconds between requests, and the nightly run allows a
// scraper five minutes. Later shows get their text and picture as they come nearer.
const CRAWL_DELAY_MS = 10_000
const MAX_SHOW_PAGES = 15
const LONGEST_READ_MS = 3 * 60_000
// "RUBBERBAND – 2027-03-12 20:00"
const LISTED = /^(.+?)\s*[–-]\s*(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/

interface WordPressItem {
  id?: number
  status?: string
  link?: string
  title?: { rendered?: string }
}

interface PlatformOptions {
  timezone: string
  now: Date
  until: Date
}

interface ShowDetails {
  description?: string
  imageUrl?: string
  coverCharge?: string
  ticketUrl?: string
  // By performance number, for a show with several
  ticketUrls: Map<string, string>
}

// The season in a title is for the staff
const cleanTitle = (item: WordPressItem) => decodeHtmlEntities(item.title?.rendered ?? '').replace(/\s+FY\d{2}$/i, '').replace(/\s+/g, ' ').trim()
const words = (title: string) => title.normalize('NFD').replace(/[\u0300-\u036f’']/g, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** The show a performance belongs to. The two are titled separately: "KURT ELLING WITH FRED HERSCH", "Kurt Elling's Wildflowers". */
// How many shows' titles begin
const COMMON_OPENING = /^(?:an? |the |evening |global arts|live |celebrat|tribute|music of)/

function findShow(name: string, shows: WordPressItem[]): WordPressItem | undefined {
  const wanted = words(name)
  const joined = wanted.join(' ')
  const titled = shows.map(show => ({ show, title: words(cleanTitle(show)).join(' ') })).filter(({ title }) => title)
  // The title that says the most, when several fit
  const longest = [...titled].sort((a, b) => b.title.length - a.title.length)
  // Only when it can be one show and no other
  const opening = wanted.slice(0, 2).join(' ')
  const alike = wanted.length > 2 && !COMMON_OPENING.test(joined) ? titled.filter(({ title }) => title.startsWith(opening)) : []
  const byOpening = alike.length === 1 ? alike[0] : undefined
  return (titled.find(({ title }) => title === joined)
    ?? longest.find(({ title }) => `${title} `.startsWith(`${joined} `) || `${joined} `.startsWith(`${title} `))
    // "kurt elling" begins "kurt ellings wildflowers"
    ?? byOpening)?.show
}

/**
 * The coming performances. One whose show has no page is not announced, and is
 * given in `unlisted`. Throws when the lists are not as expected. Exported for testing.
 */
export function parsePlatformListing(performances: unknown, shows: unknown, options: PlatformOptions): { events: ScrapedEvent[]; unlisted: string[]; unread: string[] } {
  if (!Array.isArray(performances) || !Array.isArray(shows)) throw new Error('Site\'s answer is not a list')

  const events: ScrapedEvent[] = []
  const unlisted: string[] = []
  const unread: string[] = []
  let readable = 0
  for (const item of performances as WordPressItem[]) {
    const listed = decodeHtmlEntities(item.title?.rendered ?? '').trim().match(LISTED)
    if (!item.id) continue
    if (!listed) {
      unread.push(`${thePlatformConfig.id}-${item.id}`)
      continue
    }
    readable++
    const startsAt = fromZonedTime(`${listed[2]}T${listed[3]}:00`, options.timezone)
    if (startsAt < options.now || startsAt > options.until) continue

    const show = findShow(listed[1]!, shows as WordPressItem[])
    const page = parseUrl(show?.link)
    if (!show || !page) {
      unlisted.push(listed[1]!)
      // One saved before still has its performance, so it stays
      unread.push(`${thePlatformConfig.id}-${item.id}`)
      continue
    }
    events.push({
      title: cleanTitle(show),
      startsAt,
      yearGiven: true,
      dateIsLocal: true,
      sourceUrl: page.href,
      sourceEventId: `${thePlatformConfig.id}-${item.id}`,
      // Until its page has been read
      detailsUnread: true,
    })
  }
  if (readable === 0) throw new Error('The performances could not be read')

  return { events: events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), unlisted, unread }
}

/** What a show's page adds. Exported for testing. */
export function parsePlatformShow(html: string): ShowDetails {
  const $ = cheerio.load(html)
  if ($('.mn_titl').length === 0) throw new Error('Page is not a show')

  const ticketUrls = new Map<string, string>()
  $('.performance-item').each((_, item) => {
    const id = $(item).find('a[href*="download_performance_ics="]').attr('href')?.match(/ics=(\d+)/)?.[1]
    const buy = parseUrl($(item).find('.performance-buy').attr('href'))
    if (id && buy) ticketUrls.set(id, buy.href)
  })
  const text = $('#brx-content .brxe-text').first()
  // Copied from Word, with a tag around every few letters
  text.find('span').each((_, span) => { $(span).replaceWith($(span).contents()) })
  const picture = $('.bricks-video-preview-image').attr('style')?.match(/url\(["']?([^"')]+)/)?.[1]
    ?? $('#brx-content img').not('.productions-grid img').first().attr('src')
  const price = $('.btm_lst').text().match(/tickets start at (\$\d+(?:\.\d{2})?)/i)?.[1]

  return {
    description: text.text().trim().length >= 20 ? text.html()!.trim() : undefined,
    imageUrl: parseUrl(picture)?.href,
    coverCharge: price ? `From ${price}` : undefined,
    ticketUrl: parseUrl($('.by_btn').attr('href'))?.href,
    ticketUrls,
  }
}

async function readList(type: string, fetchJson: (url: string) => Promise<unknown>): Promise<unknown[]> {
  const items: unknown[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    let list: unknown
    try {
      list = await fetchJson(`${API}/${type}?per_page=${PER_PAGE}&page=${page}&_fields=id,status,link,title`)
    } catch (error) {
      // WordPress answers this way past the last page, when that one was full
      if (page > 1 && error instanceof Error && error.message.startsWith('HTTP 400 ')) return items
      throw error
    }
    if (!Array.isArray(list)) throw new Error('Site\'s answer is not a list')
    items.push(...list)
    if (list.length < PER_PAGE) return items
  }
  throw new Error(`List of ${type}s has more than ${MAX_PAGES} pages; not saving part of it`)
}

/** Reads the lists, then the pages of the soonest shows. Exported for testing. */
export async function readPlatform(
  options: PlatformOptions,
  fetchJson: (url: string) => Promise<unknown>,
  fetchPage: (url: string) => Promise<string>,
  maxShowPages = MAX_SHOW_PAGES,
  clock: () => number = Date.now
): Promise<{ events: ScrapedEvent[]; unlisted: string[]; failedUrls: string[] }> {
  const startedAt = clock()
  const performances = await readList('performance', fetchJson)
  const shows = await readList('production', fetchJson)
  const { events, unlisted, unread } = parsePlatformListing(performances, shows, options)

  const failedUrls = [...unread]
  const readPage = detailPages(thePlatformConfig.url, { fetchPage, clock })
  for (const url of [...new Set(events.map(event => event.sourceUrl))].slice(0, maxShowPages)) {
    if (clock() - startedAt >= LONGEST_READ_MS) break
    try {
      const { ticketUrls, ticketUrl, ...details } = parsePlatformShow(await readPage(url))
      for (const event of events.filter(event => event.sourceUrl === url)) {
        Object.assign(event, details, { ticketUrl: ticketUrls.get(event.sourceEventId!.split('-').at(-1)!) ?? ticketUrl, detailsUnread: undefined })
      }
    } catch (error) {
      console.warn(`[${thePlatformConfig.name}] ${url}:`, error instanceof Error ? error.message : error)
      failedUrls.push(url)
    }
  }
  return { events, unlisted, failedUrls }
}

export class ThePlatformScraper implements BaseScraper {
  config = thePlatformConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    let events: ScrapedEvent[] = []
    let failedUrls: string[] = []
    let requests = 0
    const inTurn = async <T>(fetchOne: (url: string) => Promise<T>, url: string): Promise<T> => {
      if (requests++ > 0) await new Promise(resolve => setTimeout(resolve, CRAWL_DELAY_MS))
      return fetchOne(url)
    }
    try {
      const now = new Date()
      const result = await readPlatform(
        { timezone: this.config.timezone, now, until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000) },
        url => inTurn(politeFetchJson, url),
        url => inTurn(politeFetchText, url)
      )
      events = result.events
      failedUrls = result.failedUrls
      console.log(`[${this.config.name}] Scraped ${events.length} events in ${requests} requests`)
      if (result.unlisted.length > 0) console.log(`[${this.config.name}] No page yet for: ${result.unlisted.join(', ')}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
