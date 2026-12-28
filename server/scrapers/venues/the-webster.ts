import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { parseAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { asHtml, atVenue, clean, clockTime, doorsBefore, inWindow, linkOnPage, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/** The Webster, Hartford, CT: the main hall and the smaller Underground. The list has no years. */
export const theWebsterConfig: ScraperConfig = {
  id: 'the-webster',
  name: 'The Webster',
  venueSlug: 'the-webster',
  url: 'https://thewebsterct.com/events/',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const sentence = (text: string) => text && `${text[0]!.toUpperCase()}${text.slice(1).replace(/[.\s]+$/, '')}.`

export function parseWebster(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('.rhpSingleEvent').toArray()) {
    const show = $(element)
    const sourceUrl = linkOnPage(show.find('a.url').first().attr('href'), options.pageUrl)
    const slug = sourceUrl?.match(/\/event\/([^/]+)/)?.[1]
    const title = clean(show.find('#eventTitle').first().text())
    const day = clean(show.find('#eventDate').first().text()).match(/^([A-Z][a-z]+),? ([A-Z][a-z]+) (\d{1,2})\b/i)
    const date = day ? listedDate(day[2]!, Number(day[3]), { weekday: day[1] }, options.now) : undefined
    const times = clean(show.find('[class*="time-text--list"]').first().text())
    const doors = clockTime(times.match(/doors:?[^/]*/i)?.[0])
    const start = clockTime(times.match(/show:?.*/i)?.[0]) ?? doors
    if (!sourceUrl || !slug || !title || !date || !start) {
      if (sourceUrl) options.unread.push(sourceUrl)
      continue
    }
    readable++
    const startsAt = atVenue(date, start, options.timezone)
    if (!inWindow(startsAt, options)) continue
    const room = clean(show.find('.venueLink').first().text())
    const about = [sentence(clean(show.find('#evSubHead').text())), /underground/i.test(room) ? `In ${room}.` : ''].filter(Boolean)
    events.push({
      title,
      description: asHtml(about.join(' ')) || undefined,
      startsAt,
      doorsAt: doorsBefore(startsAt, date, doors, options.timezone),
      dateIsLocal: true,
      ageRestriction: parseAge(show.find('.eventAgeRestriction').text()),
      ticketUrl: parseUrl(show.find('.rhp-event-cta a').first().attr('href'))?.href,
      sourceUrl,
      sourceEventId: `${options.idPrefix}-${slug}`,
      imageUrl: parseUrl(show.find('img.eventListImage').attr('src'))?.href,
    })
  }
  mustHaveRead(readable)
  return events
}

export class TheWebsterScraper extends ListScraper {
  constructor() {
    super(theWebsterConfig, parseWebster)
  }
}
