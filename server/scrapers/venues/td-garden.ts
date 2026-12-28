import * as cheerio from 'cheerio'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseUrl } from '../utils/links'
import { detailPages } from '../utils/detail-pages'
import { politeFetchJson } from '../utils/polite-fetch'

/**
 * TD Garden, Boston, MA. A Carbonhouse site: the events page adds to its list
 * from /events/events_ajax/<offset>, which has the whole calendar. Each show's
 * own page gives its dates, times, doors and ticket links.
 *
 * Concerts and shows only. Two in three listings are sports, and are left out.
 */

export const tdGardenConfig: ScraperConfig = {
  id: 'td-garden',
  name: 'TD Garden',
  venueSlug: 'td-garden',
  url: 'https://www.tdgarden.com/events',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const LIST_URL = 'https://www.tdgarden.com/events/events_ajax'
const EVERYTHING = 0
const OTHER_SPORTS = 7
const PER_PAGE = 60
const MAX_PAGES = 10
// A longer list fails the run rather than lose its later shows
const MOST_EVENT_PAGES = 60
const WINDOW_DAYS = 180
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00'
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
// Sports the site files with its concerts, or not at all
const SPORT_TITLE = /\bvs?\.? |\bbeanpot\b|\bchampionships?\b|\btournament\b|\binvitational\b|\bchallenge\b|\bbasketball\b|\bhockey\b|\bwrestling\b|\bwwe\b|\bufc\b|\bboxing\b|\bbull rid/i

export interface GardenListing {
  url: string
  title: string
  // Not given for one whose date is not set
  firstDay?: string
  // A Bruins or Celtics game
  team: boolean
  imageUrl?: string
}

export interface GardenOptions {
  timezone: string
  idPrefix: string
  now: Date
  // Showings after this are left out
  until: Date
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The first day named in "March 5, 2027", "February 17 – 21, 2027" or "December 30 – January 2, 2028". */
function firstDay(text: string): string | undefined {
  const months = [...text.matchAll(new RegExp(`\\b(${MONTHS.join('|')})\\b`, 'gi'))].map(([name]) => MONTHS.indexOf(name.toLowerCase()) + 1)
  const day = text.match(/[a-z]\s+(\d{1,2})\b/i)?.[1]
  const years = [...text.matchAll(/\b20\d{2}\b/g)].map(([year]) => Number(year))
  if (!months[0] || !day || !years[0]) return undefined
  // One year is the last day's
  const overNewYear = years.length === 1 && months.length > 1 && months[0] > months[1]!
  return `${overNewYear ? years[0] - 1 : years[0]}-${String(months[0]).padStart(2, '0')}-${day.padStart(2, '0')}`
}

/**
 * The listings in one piece of the list. Throws on one with no name or page,
 * as its saved show would be taken down. Exported for testing.
 */
export function parseGardenList(html: string): GardenListing[] {
  const $ = cheerio.load(html)
  return $('.eventItem').toArray().map((element) => {
    const item = $(element)
    const link = item.find('.title a').first()
    const url = parseUrl(link.attr('href'))
    const title = clean(link.text())
    const day = firstDay(clean(item.find('.date').first().text()))
    if (!url || !title) throw new Error(`A listing could not be read: ${title || url?.href || 'no title'}`)
    return { url: url.href, title, firstDay: day, team: item.is('.bruins, .celtics'), imageUrl: parseUrl(item.find('.thumb img').attr('src'))?.href }
  })
}

/** Whether a listing is a game or a match. `filed` has the pages the site files under Other Sports. */
export function isGardenSport(listing: GardenListing, filed: ReadonlySet<string>): boolean {
  return listing.team || filed.has(listing.url) || SPORT_TITLE.test(listing.title)
}

/** A whole category of the list, asked for until an empty answer. Exported for testing. */
export async function fetchGardenList(category: number, fetchJson: (url: string) => Promise<unknown>): Promise<GardenListing[]> {
  const listings: GardenListing[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const html = await fetchJson(`${LIST_URL}/${listings.length}?category=${category}&venue=0&team=0&exclude=&per_page=${PER_PAGE}&came_from_page=event-list-page`)
    if (typeof html !== 'string') throw new Error('The answer is not a list of events')
    if (!html.trim()) return listings
    const found = parseGardenList(html)
    if (found.length === 0) throw new Error('The answer is not a list of events')
    listings.push(...found)
  }
  throw new Error(`List has more than ${MAX_PAGES} pages; not saving part of it`)
}

function clockTime(text: string): string | undefined {
  const match = text.match(/(\d{1,2}):(\d{2})\s*([ap])m/i)
  if (!match) return undefined
  return `${String((Number(match[1]) % 12) + (match[3]!.toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0')}:${match[2]}`
}

/**
 * An event for each showing on a show's page. Throws when there are none, or one
 * cannot be read. Exported for testing.
 */
export function parseGardenDetail(html: string, listing: GardenListing, options: GardenOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const showings = $('.event_showings [id^="showing_"]').toArray()
  if (showings.length === 0) throw new Error(`Page has no showings: ${listing.url}`)

  const body = $('.event_description').first()
  body.find('script, style').remove()
  const description = clean(body.text()).length >= 20 ? body.html()?.trim() : undefined
  const doors = clockTime($('.sidebar_event_doors').first().text())
  const today = formatInTimeZone(options.now, options.timezone, 'yyyy-MM-dd')

  const events: ScrapedEvent[] = []
  for (const element of showings) {
    const showing = $(element)
    const day = firstDay(clean(showing.find('.m-date__singleDate').first().text()))
    if (!day) throw new Error(`A showing could not be read: ${listing.url}`)
    const time = clockTime(showing.find('.time').first().text())
    const startsAt = fromZonedTime(`${day}T${time ?? PLACEHOLDER_TIME}:00`, options.timezone)
    // One with no time is still listed for the rest of its day
    if ((time ? startsAt < options.now : day < today) || startsAt > options.until) continue

    // One door time is given for all the showings, so it is only right for some
    const doorsAt = doors && time ? fromZonedTime(`${day}T${doors}:00`, options.timezone) : undefined
    const early = doorsAt ? startsAt.getTime() - doorsAt.getTime() : 0
    events.push({
      title: listing.title,
      description,
      startsAt,
      startTimeUnknown: time ? undefined : true,
      yearGiven: true,
      dateIsLocal: true,
      doorsAt: early > 0 && early <= 3 * 60 * 60 * 1000 ? doorsAt : undefined,
      ticketUrl: parseUrl(showing.find('a.tickets').first().attr('href'))?.href,
      sourceUrl: listing.url,
      sourceEventId: `${options.idPrefix}-${element.attribs.id!.replace('_', '-')}`,
      imageUrl: listing.imageUrl,
    })
  }
  return events
}

export class TDGardenScraper implements BaseScraper {
  config = tdGardenConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const options = {
        timezone: this.config.timezone,
        idPrefix: this.config.id,
        now,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000),
      }
      const listings = await fetchGardenList(EVERYTHING, politeFetchJson)
      if (listings.length === 0) throw new Error('The list of events is empty')
      const sports = new Set((await fetchGardenList(OTHER_SPORTS, politeFetchJson)).map(listing => listing.url))
      const lastDay = formatInTimeZone(options.until, options.timezone, 'yyyy-MM-dd')
      const shows = new Map(listings
        .filter(listing => !isGardenSport(listing, sports) && (!listing.firstDay || listing.firstDay <= lastDay))
        .map(listing => [listing.url, listing]))
      if (shows.size > MOST_EVENT_PAGES) throw new Error(`More than ${MOST_EVENT_PAGES} shows; not saving part of them`)

      const readPage = detailPages(this.config.url)
      for (const show of shows.values()) {
        try {
          events.push(...parseGardenDetail(await readPage(show.url), show, options))
        } catch (error) {
          console.error(`[${this.config.name}] ${show.title}:`, error instanceof Error ? error.message : error)
          failedUrls.push(show.url)
        }
      }
      if (shows.size > 0 && failedUrls.length === shows.size) throw new Error('None of the show pages could be read')
      events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      console.log(`[${this.config.name}] Scraped ${events.length} events from ${shows.size} shows; ${listings.length - shows.size} listings left out`)
    } catch (error) {
      events = []
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
