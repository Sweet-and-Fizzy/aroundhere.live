import * as cheerio from 'cheerio'
import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseAge } from '../utils/ages'
import { isTicketHost, parseUrl } from '../utils/links'
import { findStartTime } from '../utils/page-times'
import { detailPages } from '../utils/detail-pages'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Crystal Ballroom, Somerville, MA. One page lists every show with its date,
 * times, age and ticket link; each show's own page adds the text.
 */

export const crystalBallroomConfig: ScraperConfig = {
  id: 'crystal-ballroom',
  name: 'Crystal Ballroom',
  venueSlug: 'crystal-ballroom',
  url: 'https://www.crystalballroomboston.com/events/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // No defaultAgeRestriction: it changes by show, and the list gives it
}

const WINDOW_DAYS = 180
const PLACEHOLDER_TIME = '20:00'
// About twice what the hall lists. Past this the later shows go without text.
const MAX_EVENT_PAGES = 60
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// A pass to several shows that are listed themselves
const NOT_A_SHOW = /\bfestival pass\b|\bprivate (?:event|party)\b|^closed\b/i

/**
 * The shows on the events page, and the pages of any that could not be read.
 * Throws when there is no list or none of it can be read. Exported for testing.
 */
export function parseCrystalList(html: string, options: { now: Date; until: Date }): { events: ScrapedEvent[]; unread: string[] } {
  const { timezone, id } = crystalBallroomConfig
  const $ = cheerio.load(html)
  if ($('#event-listings').length === 0) throw new Error('Page has no events list')

  const events: ScrapedEvent[] = []
  const unread: string[] = []
  let failed = 0
  const listings = $('#event-listings article').toArray()
  for (const element of listings) {
    const listing = $(element)
    const link = listing.find('.entry-title a').first()
    const title = link.text().replace(/\s+/g, ' ').trim()
    const page = parseUrl(link.attr('href'))
    const postId = listing.attr('id')?.match(/^event-(\d+)$/)?.[1]
    const meta = listing.find('.event-meta').text().replace(/\s+/g, ' ')
    const [, monthName, day, year] = meta.match(/\b([A-Z][a-z]{2}) (\d{1,2}), (\d{4})\b/) ?? []
    const month = MONTHS.indexOf(monthName ?? '') + 1
    if (!title || !page || !postId || !month) {
      failed++
      if (postId) unread.push(`${id}-${postId}`)
      unread.push(page?.href ?? crystalBallroomConfig.url)
      continue
    }
    if (NOT_A_SHOW.test(title)) continue

    const date = `${year}-${String(month).padStart(2, '0')}-${day!.padStart(2, '0')}`
    const at = (label: string) => {
      const time = findStartTime([`Show ${meta.match(new RegExp(`\\b${label} (\\d{1,2}:\\d{2} [ap]m)`, 'i'))?.[1] ?? ''}`])
      return time ? fromZonedTime(`${date}T${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}:00`, timezone) : undefined
    }
    const showAt = at('Show')
    const startsAt = showAt ?? fromZonedTime(`${date}T${PLACEHOLDER_TIME}:00`, timezone)
    // One with no time is still listed for the rest of its day
    const over = showAt ?? fromZonedTime(`${date}T23:59:59`, timezone)
    if (over < options.now || startsAt > options.until) continue

    events.push({
      title,
      startsAt,
      startTimeUnknown: showAt ? undefined : true,
      yearGiven: true,
      dateIsLocal: true,
      doorsAt: at('Doors'),
      ageRestriction: parseAge(listing.find('.event-meta .fa-user').parent().text()),
      ticketUrl: listing.find('.event-link a').toArray().map(a => parseUrl($(a).attr('href'))).find(url => url && isTicketHost(url))?.href,
      sourceUrl: page.href,
      sourceEventId: `${id}-${postId}`,
      imageUrl: parseUrl(listing.find('img').attr('data-src'))?.href,
    })
  }
  if (listings.length > 0 && failed === listings.length) throw new Error('The events on the page could not be read')
  return { events: events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), unread }
}

/** The text of a show's own page, if it has any. Exported for testing. */
export function parseCrystalDescription(html: string): string | undefined {
  const $ = cheerio.load(html)
  const body = $('.entry-content .event-content').first()
  if (body.length === 0) throw new Error('Page has no event text')
  body.find('.performers, script, style, iframe').remove()
  return body.text().trim() ? body.html()!.trim() : undefined
}

export class CrystalBallroomScraper implements BaseScraper {
  config = crystalBallroomConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    const events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const list = parseCrystalList(await politeFetchText(this.config.url), { now, until: new Date(now.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000) })
      failedUrls.push(...list.unread)
      const readPage = detailPages(this.config.url)
      for (const [i, event] of list.events.entries()) {
        try {
          events.push(i < MAX_EVENT_PAGES ? { ...event, description: parseCrystalDescription(await readPage(event.sourceUrl)) } : { ...event, detailsUnread: true })
        } catch (error) {
          // Left out, so that a saved show keeps its text
          console.warn(`[${this.config.name}] ${event.sourceUrl}:`, error instanceof Error ? error.message : error)
          failedUrls.push(event.sourceUrl)
        }
      }
      if (list.events.length > 0 && events.length === 0) throw new Error('None of the event pages could be read')
      console.log(`[${this.config.name}] Scraped ${events.length} events`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
