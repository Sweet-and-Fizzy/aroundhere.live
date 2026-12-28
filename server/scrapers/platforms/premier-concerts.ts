import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { parseAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { asHtml, atVenue, clean, clockTime, doorsBefore, inWindow, linkOnPage, ListScraper, mustHaveRead, type ReadOptions } from './list-scraper'

/**
 * Venues run by Premier Concerts: College Street Music Hall, and later District Music Hall.
 * The home page lists every show. The site asks robots not to open the shows' own
 * pages, so this reads only the list.
 */
export function parsePremierList(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('article.sg__event').toArray()) {
    const show = $(element)
    const title = clean(show.find('.sg__title').first().text())
    const link = show.find('.sg__title a').first().attr('href')
    const ticketUrl = parseUrl(show.find('a.book-now__link').first().attr('href'))?.href
    const id = (link ?? ticketUrl)?.match(/-(\d{8,})\/?(?:[?#]|$)/)?.[1]
    // Written as UTC, but it is the time at the venue
    const listed = show.find('time.eaw-time').first().attr('datetime')?.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/)
    if (!title || !id || !listed) {
      if (id) options.unread.push(`${options.idPrefix}-eventbrite-${id}`)
      continue
    }
    readable++
    const times = show.find('.door-time').text()
    const startsAt = atVenue(listed[1]!, clockTime(times.match(/show:.*/is)?.[0]) ?? listed[2]!, options.timezone)
    if (!inWindow(startsAt, options)) continue
    // "An Evening with" leads into the title, and means nothing by itself
    const support = clean(show.find('.sg__summary').text()).replace(/^.*\bwith$/i, '')
    events.push({
      title,
      description: support ? asHtml(`${support[0]!.toUpperCase()}${support.slice(1)}`) : undefined,
      startsAt,
      doorsAt: doorsBefore(startsAt, listed[1]!, clockTime(times.match(/doors:[^|]*/i)?.[0]), options.timezone),
      yearGiven: true,
      dateIsLocal: true,
      ageRestriction: parseAge(show.find('.age-restriction').text()),
      ticketUrl,
      sourceUrl: linkOnPage(link, options.pageUrl) ?? options.pageUrl,
      sourceEventId: `${options.idPrefix}-eventbrite-${id}`,
      imageUrl: parseUrl(show.find('img').first().attr('src'))?.href,
    })
  }
  mustHaveRead(readable)
  return events
}

export abstract class PremierConcertsScraper extends ListScraper {
  constructor(config: ScraperConfig) {
    super(config, parsePremierList)
  }
}
