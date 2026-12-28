import { fromZonedTime } from 'date-fns-tz'
import { decodeHtmlEntities } from '../../utils/html'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { parseUrl } from '../utils/links'
import { pageLines } from '../utils/page-times'
import { politeFetchJson } from '../utils/polite-fetch'

/**
 * Jordan Hall, Boston, MA, at the New England Conservatory. The school's public
 * Trumba feed lists every hall in one request; this keeps Jordan Hall. Outside
 * presenters (Handel + Haydn, Vivo) are in it too.
 */

export const jordanHallConfig: ScraperConfig = {
  id: 'jordan-hall',
  name: 'Jordan Hall',
  venueSlug: 'jordan-hall',
  url: 'https://nec.trumba.com/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const FEED_URL = 'https://www.trumba.com/calendars/nec.json'
const WINDOW_DAYS = 180
const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})$/
// Stand-in start for a date with no time; startTimeUnknown keeps it from being shown
const PLACEHOLDER_TIME = '20:00:00'
// "Scarlatti Sonatas | March 7th| 8:00 p.m."
const DATE_IN_TITLE = /\s*\|\s*(?:jan|febr)uary\s+\d.*$|\s*\|\s*(?:march|april|may|june|july|august|(?:septem|octo|novem|decem)ber)\s+\d.*$/i
// Tells students how to use the school's streaming password
const STREAMING_NOTICE = /<em>\s*(?:<em>)?\s*The live stream of this event is available to NEC Community[\s\S]*?<\/em>(?:\s*<\/em>)?/gi

interface TrumbaEvent {
  eventID?: number
  title?: string
  description?: string
  location?: string
  startDateTime?: string
  endDateTime?: string
  allDay?: boolean
  canceled?: boolean
  eventImage?: { url?: string } | null
  permaLinkUrl?: string
  customFields?: Array<{ label?: string; value?: unknown }>
}

function describe(event: TrumbaEvent, field: (label: string) => string): string | undefined {
  const parts = [(event.description ?? '').replace(STREAMING_NOTICE, ''), field('Artist(s)'), field('Program')]
    .filter(part => pageLines(part).join(' ').length >= 3)
    .map(part => `<div>${part}</div>`)
  const html = parts.join('\n')
  return html && pageLines(html).join(' ').length >= 20 ? html : undefined
}

/**
 * The public Jordan Hall concerts in the feed. Throws when the feed has none, or
 * marks none as public: an empty answer would take the saved shows down.
 * Exported for testing.
 */
export function parseNecFeed(body: unknown, options: { timezone: string; now: Date; until: Date; unread?: string[] }): ScrapedEvent[] {
  if (!Array.isArray(body)) throw new Error('Feed is not a list of events')
  const here = (body as TrumbaEvent[]).filter(event => event.location?.trim() === 'Jordan Hall')
  if (here.length === 0) throw new Error('Feed has no Jordan Hall events')

  const events: ScrapedEvent[] = []
  let open = 0
  for (const event of here) {
    const field = (label: string) => String(event.customFields?.find(item => item.label === label)?.value ?? '')
    if (field('Open to the Public').trim().toLowerCase() !== 'yes') continue
    open++

    const title = decodeHtmlEntities(event.title ?? '').replace(/\s+/g, ' ').trim()
    const start = event.startDateTime?.match(LOCAL_TIME)
    if (event.canceled) continue
    if (!event.eventID || !title || !start) {
      if (event.eventID) options.unread?.push(`jordan-hall-trumba-${event.eventID}`)
      continue
    }

    const startsAt = fromZonedTime(`${start[1]}T${event.allDay ? PLACEHOLDER_TIME : start[2]}`, options.timezone)
    const over = event.allDay ? fromZonedTime(`${start[1]}T23:59:59`, options.timezone) : startsAt
    if (over < options.now || startsAt > options.until) continue
    const endsAt = !event.allDay && LOCAL_TIME.test(event.endDateTime ?? '') ? fromZonedTime(event.endDateTime!, options.timezone) : undefined

    const cost = decodeHtmlEntities(field('Cost')).trim()
    const genres = decodeHtmlEntities(field('Category')).split(',').map(genre => genre.trim()).filter(Boolean)
    events.push({
      title: title.replace(DATE_IN_TITLE, '') || title,
      description: describe(event, field),
      startsAt,
      startTimeUnknown: event.allDay ? true : undefined,
      yearGiven: true,
      dateIsLocal: true,
      endsAt: endsAt && endsAt > startsAt ? endsAt : undefined,
      coverCharge: cost && !/^various$/i.test(cost) ? cost : undefined,
      ticketUrl: parseUrl(decodeHtmlEntities(field('Tickets').match(/href="([^"]+)"/)?.[1] ?? ''))?.href,
      sourceUrl: parseUrl(event.permaLinkUrl)?.href ?? jordanHallConfig.url,
      // Each date of a series has its own number
      sourceEventId: `jordan-hall-trumba-${event.eventID}`,
      imageUrl: parseUrl(event.eventImage?.url)?.href,
      genres: genres.length > 0 ? genres : undefined,
    })
  }
  if (open === 0) throw new Error('Feed marks no Jordan Hall events as open to the public')

  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

export class JordanHallScraper implements BaseScraper {
  config = jordanHallConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      events = parseNecFeed(await politeFetchJson(FEED_URL), {
        timezone: this.config.timezone,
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
