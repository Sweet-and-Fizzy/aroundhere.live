import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { statedAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { atVenue, clean, clockTime, inWindow, linkOnPage, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/** Elicit Brewing Company, Manchester, CT. The page is only for this one of its breweries. */
export const elicitManchesterConfig: ScraperConfig = {
  id: 'elicit-manchester',
  name: 'Elicit Brewing Company',
  venueSlug: 'elicit-manchester',
  url: 'https://www.elicitbrewing.com/manchester/events',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

// "Live Music with Vivid | Friday at Elicit Manchester", often with the wrong day
const PLACE_AND_DAY = /\s*\|[^|]*\bat elicit\b.*$/i

export function parseElicit(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('.blog35_item').toArray()) {
    const item = $(element)
    const path = item.find('a.blog35_item-link').attr('href')
    const sourceUrl = linkOnPage(path, options.pageUrl)
    const title = clean(item.find('h3').first().text()).replace(PLACE_AND_DAY, '')
    const when = item.find('.blog35_date-wrapper').children().toArray().map(part => clean($(part).text()))
    const day = when[0]?.match(/^([A-Z][a-z]+) (\d{1,2}), (20\d{2})$/)
    const date = day ? listedDate(day[1]!, Number(day[2]), { year: Number(day[3]) }, options.now) : undefined
    const clock = clockTime(when[1])
    if (!path || !sourceUrl || !title || !date || !clock) {
      if (sourceUrl) options.unread.push(sourceUrl)
      continue
    }
    readable++
    const startsAt = atVenue(date, clock, options.timezone)
    if (!inWindow(startsAt, options)) continue
    const about = clean(item.find('.text-style-3lines').first().text())
    events.push({
      title,
      description: about.length >= 20 ? $('<i>').text(about).html()! : undefined,
      startsAt,
      yearGiven: true,
      dateIsLocal: true,
      ageRestriction: statedAge(about),
      sourceUrl,
      sourceEventId: `${options.idPrefix}-${path.split('/').filter(Boolean).at(-1)}`,
      imageUrl: parseUrl(item.find('img.blog35_image').attr('src'))?.href,
    })
  }
  mustHaveRead(readable, 'events')
  return events
}

export class ElicitManchesterScraper extends ListScraper {
  constructor() {
    super(elicitManchesterConfig, parseElicit)
  }
}
