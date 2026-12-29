import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { asHtml, atVenue, clean, clockTime, endAfter, inWindow, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/**
 * Ornithology Jazz Club, Brooklyn, NY. A SpotHopper site that lists each show
 * with its day, its times and who is playing. It has no pictures of the shows.
 */
export const ornithologyConfig: ScraperConfig = {
  id: 'ornithology',
  name: 'Ornithology Jazz Club',
  venueSlug: 'ornithology',
  url: 'https://ornithologyjazzclub.com/events/',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The club does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

export function parseOrnithology(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('section:has(.event-day)').toArray()) {
    const listing = $(element)
    const id = listing.attr('id')
    if (!id) continue
    const sourceUrl = `${options.pageUrl}#${id}`
    const title = clean(listing.find('h2').first().text())
    const [, weekday, month, day] = clean(listing.find('.event-day').text()).match(/^([a-z]+) ([a-z]+) (\d{1,2})/i) ?? []
    const date = month && listedDate(month, Number(day), { weekday }, options.now)
    const [starts, ends] = listing.find('.event-time').text().split(' - ')
    const clock = clockTime(starts)
    if (!title || !date || !clock) {
      options.unread.push(sourceUrl)
      continue
    }
    readable++
    const startsAt = atVenue(date, clock, options.timezone)
    if (!inWindow(startsAt, options)) continue
    const players = listing.find('.event-info-text p').toArray().map(line => clean($(line).text())).filter(Boolean)
    events.push({
      title,
      description: players.length > 0 ? players.map(asHtml).join('<br>\n') : undefined,
      startsAt,
      endsAt: endAfter(startsAt, date, clockTime(ends), options.timezone),
      sourceUrl,
      // The dates of a repeating show may share an id
      sourceEventId: `${options.idPrefix}-${id}${listing.find('[data-is-recurring="true"]').length > 0 ? `-${date}` : ''}`,
    })
  }
  mustHaveRead(readable)
  return events
}

export class OrnithologyScraper extends ListScraper {
  constructor() {
    super(ornithologyConfig, parseOrnithology)
  }
}
