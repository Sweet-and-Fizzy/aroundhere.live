import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { slugify } from '../../utils/html'
import { atVenue, clean, clockTime, inWindow, listedDate, ListScraper, type ReadOptions } from '../platforms/list-scraper'

/** The Hungry Tiger, Manchester, CT. One page for this month and one for next, written by hand. Only the bands listed under a date are read, not the weekly open mics and karaoke, which have none. */
export const hungryTigerConfig: ScraperConfig = {
  id: 'hungry-tiger',
  name: 'The Hungry Tiger',
  venueSlug: 'hungry-tiger',
  url: 'http://www.thehungrytiger.com/this.html',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const PAGES = ['http://www.thehungrytiger.com/this.html', 'http://www.thehungrytiger.com/next.html']

export function parseHungryTiger(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const year = clean($('.schedule-month').first().text()).match(/^[A-Z][a-z]+ (20\d{2})$/)?.[1]
  if (!year) throw new Error('Page does not say which month it is for')

  const events: ScrapedEvent[] = []
  for (const element of $('.event-date-label').toArray()) {
    const label = clean($(element).text()).match(/^(?:[a-z]+,? )?([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?$/i)
    // The weekday it is listed under tells the year better than the heading, which is easy to forget to change
    const weekday = clean($(element).closest('.day-card').find('h2').first().text()).replace(/s$/i, '')
    const date = label
      ? listedDate(label[1]!, Number(label[2]), { weekday }, options.now) ?? listedDate(label[1]!, Number(label[2]), { year: Number(year) }, options.now)
      : undefined
    // Its bands could not be told apart from ones taken off the page
    if (!date) throw new Error(`Could not read the date "${clean($(element).text()).slice(0, 40)}"`)
    for (const line of $(element).parent().find('.event-details p').toArray()) {
      const act = $(line).clone()
      const clock = clockTime(act.find('span').text())
      act.find('span').remove()
      const title = clean(act.text())
      if (!title) continue
      const sourceEventId = `${options.idPrefix}-${date}-${slugify(title)}`
      if (!clock) {
        // Perhaps a band whose time is not settled, perhaps the price of a drink
        options.unread.push(sourceEventId)
        continue
      }
      const startsAt = atVenue(date, clock, options.timezone)
      if (!inWindow(startsAt, options)) continue
      events.push({
        title,
        startsAt,
        yearGiven: true,
        dateIsLocal: true,
        sourceUrl: options.pageUrl,
        sourceEventId,
      })
    }
  }
  // A month near its end has nothing left, so an empty page is not an error
  return events
}

export class HungryTigerScraper extends ListScraper {
  constructor() {
    super(hungryTigerConfig, parseHungryTiger, PAGES)
  }
}
