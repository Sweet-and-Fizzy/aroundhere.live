import * as cheerio from 'cheerio'
import { fromZonedTime } from 'date-fns-tz'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { statedAge } from '../utils/ages'
import { priceRange } from '../utils/price'
import { clean, inWindow, linkOnPage, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/** Sea Tea Comedy Theater, Hartford, CT. The calendar also has classes at the studios up the street, which are left out. */
export const seaTeaComedyTheaterConfig: ScraperConfig = {
  id: 'sea-tea-comedy-theater',
  name: 'Sea Tea Comedy Theater',
  venueSlug: 'sea-tea-comedy-theater',
  url: 'https://seateaimprov.com/calendar/',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

interface SeaTeaEvent {
  '@type'?: string
  'name'?: string
  'description'?: string
  'startDate'?: string
  'endDate'?: string
  'eventStatus'?: string
  'location'?: { name?: string }
  'url'?: string
  'image'?: string[]
  'offers'?: Array<{ price?: string | number }> | null
}

export function parseSeaTea(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('script[type="application/ld+json"]').toArray()) {
    let item: SeaTeaEvent
    try {
      item = JSON.parse($(element).text()) as SeaTeaEvent
    } catch {
      continue
    }
    if (item['@type'] !== 'Event') continue
    const title = clean(item.name ?? '')
    const sourceUrl = linkOnPage(item.url, options.pageUrl)
    // Its own shows come from Eventbrite with true times. Ones typed in by hand,
    // which mostly lead to another site, have the time at the theater marked as UTC.
    const typedIn = sourceUrl && !/^https:\/\/seateaimprov\.com\/event\/\d+/.test(sourceUrl)
    const moment = (time: string | undefined) => typedIn ? fromZonedTime((time ?? '').slice(0, 19), options.timezone) : new Date(time ?? NaN)
    const startsAt = moment(item.startDate)
    if (!title || !sourceUrl || isNaN(startsAt.getTime())) {
      if (sourceUrl) options.unread.push(sourceUrl)
      continue
    }
    readable++
    if (!/\btheater\b/i.test(item.location?.name ?? '') || /cancel/i.test(item.eventStatus ?? '') || !inWindow(startsAt, options)) continue
    const endsAt = moment(item.endDate)
    const about = clean(item.description ?? '')
    const offers = Array.isArray(item.offers) ? item.offers : []
    events.push({
      title,
      description: about.length >= 20 ? $('<i>').text(about).html()! : undefined,
      startsAt,
      endsAt: endsAt > startsAt ? endsAt : undefined,
      yearGiven: true,
      ageRestriction: statedAge(about),
      coverCharge: priceRange(offers.map(offer => Number(offer.price ?? NaN))),
      ticketUrl: offers.length > 0 ? sourceUrl : undefined,
      sourceUrl,
      // Several showings can share an address
      sourceEventId: `${options.idPrefix}-${new URL(sourceUrl).pathname.match(/\/event\/(\d+)/)?.[1] ?? `${new URL(sourceUrl).hostname}-${startsAt.toISOString().slice(0, 16)}`}`,
      imageUrl: linkOnPage(item.image?.[0], options.pageUrl),
    })
  }
  mustHaveRead(readable)
  return events
}

export class SeaTeaComedyTheaterScraper extends ListScraper {
  // The page has the next thirty or so
  protected override showsOnlyTheNext = true

  constructor() {
    super(seaTeaComedyTheaterConfig, parseSeaTea)
  }
}
