import * as cheerio from 'cheerio'
import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { decodeHtmlEntities } from '../../utils/html'
import { parseUrl } from '../utils/links'
import { findStartTime } from '../utils/page-times'
import { detailPages } from '../utils/detail-pages'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Club Passim, Cambridge, MA. The live music page holds the whole calendar in
 * its scripts. The first few shows are also in its HTML and the rest in a second
 * list, "remEvents", which is where prices and doors come from. Each show's own
 * page adds the text. Classes are on another page.
 */

export const clubPassimConfig: ScraperConfig = {
  id: 'club-passim',
  name: 'Club Passim',
  venueSlug: 'club-passim',
  url: 'https://www.passim.org/live-music/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No defaultAgeRestriction: the calendar does not say, and it is a listening room, not a bar
}

const DAY_MS = 24 * 60 * 60 * 1000
const WINDOW_DAYS = 180
// Text is read for the nearer shows only, to keep the number of requests down
const TEXT_DAYS = 60
const MAX_EVENT_PAGES = 45
// The site's own code for the club; its shows in other rooms have another, or none
const CLUB = 'a0T6A000000zOSEUA2'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const FIELD = /(\w+): (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g

// Opens most listings, ahead of anything about the show
const SALE_NOTE = /^(?:all tickets have a \$|tickets (?:will be|are|go) on sale\b)/i

interface LaterShow {
  permalink?: string
  month_date?: string
  show_string?: string
  doors_open_string?: string
  cost?: string | number
  cost_member?: string
  venue?: string
  image?: string
  content?: string
}

interface Extra { doors?: string; cover?: string; image?: string; content?: string; elsewhere?: boolean }

const clean = (html: string) => decodeHtmlEntities(html).replace(/\s+/g, ' ').trim()

// The three lists share no id, but do share a page, a day and a time
const keyOf = (page = '', day = '', time = '') => `${page} ${day.replace(/(\d)(?:st|nd|rd|th)$/, '$1')} ${time}`

/** A listing's text without its sale notes and empty paragraphs. */
function tidyText($: cheerio.CheerioAPI, body: ReturnType<cheerio.CheerioAPI>): string | undefined {
  body.find('p').filter((_, p) => !$(p).text().trim() || SALE_NOTE.test($(p).text().trim())).remove()
  return body.text().trim() ? body.html()!.replace(/>\s+</g, '><').trim() : undefined
}

function readContent(html = ''): string | undefined {
  const $ = cheerio.load(html)
  return tidyText($, $('body'))
}

function readLaterShows(html: string): Map<string, Extra> {
  const json = html.match(/var remEvents = (\{.*\});/)?.[1]
  const shows = json ? Object.values(JSON.parse(json) as Record<string, LaterShow>) : []
  return new Map(shows.map(show => [keyOf(show.permalink, show.month_date, show.show_string), {
    doors: show.doors_open_string,
    cover: Number(show.cost) > 0 ? `$${show.cost}${show.cost_member ?? ''}` : undefined,
    image: show.image,
    content: readContent(show.content),
    elsewhere: show.venue !== CLUB,
  }]))
}

function readFirstShows(html: string): Map<string, Extra> {
  const $ = cheerio.load(html)
  return new Map($('ul.events > li').toArray().map((item) => {
    const own = (selector: string) => {
      const element = $(item).find(selector).first().clone()
      element.find('em').remove()
      return element.text().trim()
    }
    const time = (label: string) => $(item).find('a.doors').toArray().map(a => $(a).text().trim()).find(text => text.startsWith(label))?.slice(label.length).trim()
    const cost = own('.cost')
    return [keyOf($(item).find('a.date').attr('href'), own('a.date'), time('Show')), { doors: time('Doors'), cover: cost.startsWith('$') ? cost : undefined }]
  }))
}

/**
 * Every show at the club in the window. Throws when the calendar is missing or
 * any of it cannot be read. Exported for testing.
 */
export function parsePassimPage(html: string, options: { now: Date; until: Date }): ScrapedEvent[] {
  const { timezone, id } = clubPassimConfig
  // Each month's calendar is given the same full list
  const list = html.split('fullCalendar({')[1]?.split(/\bevents: \[/)[1]
  const end = list?.search(/\},?\s*\]\s*,/) ?? -1
  if (!list || end < 0) throw new Error('Page has no calendar')
  const calendar = list.slice(0, end + 1)
  const extras = new Map([...readFirstShows(html), ...readLaterShows(html)])

  const events: ScrapedEvent[] = []
  for (const record of calendar.split(/(?=\{title: ")/)) {
    if (!record.trim()) continue
    const show = Object.fromEntries([...record.matchAll(FIELD)].map(([, name, double, single]) => [name, double ?? single ?? '']))
    // The time is the club's own, though marked +0000
    const [, date, clock] = show.start?.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/) ?? []
    const title = clean(show.title ?? '')
    const page = parseUrl(show.link)
    if (!title || !date || !clock || !page) throw new Error('A show on the calendar could not be read')
    if (/\bclosed\b/i.test(title)) continue

    const startsAt = fromZonedTime(`${date}T${clock}:00`, timezone)
    if (startsAt < options.now || startsAt > options.until) continue

    const detail = clean(show.detail ?? '')
    const [, month, day] = date.split('-').map(Number)
    const extra = extras.get(keyOf(show.link, `${MONTHS[month! - 1]} ${day}`, show.showtime))
    const button = cheerio.load(show.ticketButton ?? '')('a')
    const ticket = parseUrl(button.attr('href'))
    // The club sells its own tickets; Ticketmaster is for the bigger rooms it hires
    if (extra?.elsewhere || ticket?.hostname.endsWith('ticketmaster.com') || / @ /.test(`${title} ${detail}`)) continue

    const doors = findStartTime([`Show ${extra?.doors ?? ''}`])
    const doorsAt = doors ? fromZonedTime(`${date}T${String(doors.hours).padStart(2, '0')}:${String(doors.minutes).padStart(2, '0')}:00`, timezone) : undefined
    const instance = ticket?.href.match(/\/instances\/(\w+)/)?.[1]
    const genres = (show.categories ?? '').split(',').map(clean).filter((name: string) => name && name !== 'The Folk Collective')

    // The parts of a festival differ only in this line
    const isPart = /\bfestival\b/i.test(title) && detail
    events.push({
      title: isPart ? `${title}: ${detail}` : title,
      description: [detail && !isPart && `<p>${show.detail}</p>`, extra?.content].filter(Boolean).join('\n') || undefined,
      startsAt,
      yearGiven: true,
      dateIsLocal: true,
      doorsAt: doorsAt && doorsAt <= startsAt ? doorsAt : undefined,
      coverCharge: /^free$/i.test(button.text().trim()) ? 'Free' : extra?.cover,
      ticketUrl: ticket && ticket.href !== page.href ? ticket.href : undefined,
      sourceUrl: page.href,
      // The ticket code stays the same when a show moves
      sourceEventId: `${id}-${instance ?? `${show.postID}-${date}T${clock}`}`,
      imageUrl: parseUrl(extra?.image)?.href ?? parseUrl(show.imageurl)?.href,
      genres: genres.length > 0 ? genres : undefined,
    })
  }
  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

/** The text of a show's own page, if it has any. Exported for testing. */
export function parsePassimDescription(html: string): string | undefined {
  const $ = cheerio.load(html)
  const body = $('.entry-content').first()
  if (body.length === 0) throw new Error('Page has no event text')
  body.children('h2').first().remove()
  body.find('.categories, .artist-sidebar, iframe, script, style').remove()
  body.find('.artist, .artist-content').each((_, div) => {
    $(div).replaceWith($(div).contents())
  })
  return tidyText($, body)
}

export class ClubPassimScraper implements BaseScraper {
  config = clubPassimConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const listed = parsePassimPage(await politeFetchText(this.config.url), { now, until: new Date(now.getTime() + WINDOW_DAYS * DAY_MS) })
      if (listed.length === 0) throw new Error('The calendar has no shows')

      const near = listed.filter(event => event.startsAt.getTime() - now.getTime() < TEXT_DAYS * DAY_MS)
      const texts = new Map<string, string | undefined>()
      const readPage = detailPages(this.config.url)
      for (const url of [...new Set(near.map(event => event.sourceUrl))].slice(0, MAX_EVENT_PAGES)) {
        try {
          texts.set(url, parsePassimDescription(await readPage(url)))
        } catch (error) {
          console.warn(`[${this.config.name}] ${url}:`, error instanceof Error ? error.message : error)
          failedUrls.push(url)
        }
      }
      if (near.length > 0 && texts.size === 0) throw new Error('None of the event pages could be read')

      // A show whose page failed is left out, so that a saved one keeps its text
      events = listed.filter(event => !failedUrls.includes(event.sourceUrl)).map((event) => {
        const text = texts.get(event.sourceUrl)
        if (!text) return texts.has(event.sourceUrl) ? event : { ...event, detailsUnread: true }
        // The support act or occasion is given by date on the calendar only
        const detail = event.description?.match(/^<p>.*?<\/p>/)?.[0]
        return { ...event, description: detail && !text.includes(detail) ? `${detail}\n${text}` : text }
      })
      console.log(`[${this.config.name}] Scraped ${events.length} events, read ${texts.size} event pages`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
