import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { parseUrl } from '../utils/links'
import { asHtml, atVenue, clean, clockTime, inWindow, linkOnPage, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/**
 * Milford Arts Council, Milford, CT: the MAC downtown and the Firehouse Gallery.
 * The site runs The Events Calendar but asks robots not to use its feed, so this
 * reads the list people see, a page at a time.
 */
export const milfordArtsCouncilConfig: ScraperConfig = {
  id: 'milford-arts-council',
  name: 'Milford Arts Council',
  venueSlug: 'milford-arts-council',
  url: 'https://milfordarts.org/events/list/',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

// Classes, groups for members, and calls for artists to send in work
const SKIP = /^(?:.*-)?(?:class|classes|affinity-group|artist-call)$/
// An exhibit can be filed as a call for artists too; the call itself says so in its title
const EXHIBIT = 'season-exhibits'
const PLACEHOLDER_TIME = '20:00'
const DATE_TIME = '.tribe-events-calendar-list__event-datetime'

const named = (slug: string) => slug.split('-').map(word => `${word[0]?.toUpperCase() ?? ''}${word.slice(1)}`).join(' ')

export function parseMilfordArts(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('article.tribe-events-calendar-list__event').toArray()) {
    const item = $(element)
    const link = item.find('.tribe-events-calendar-list__event-title-link').first()
    const title = clean(link.text())
    const sourceUrl = linkOnPage(link.attr('href'), options.pageUrl)
    const starts = clean(item.find('.tribe-event-date-start').first().text())
    // The words leave out the year when it is this one
    const day = starts.match(/^([A-Z][a-z]+) (\d{1,2})(?:, (20\d{2}))?/)
    const date = item.find(DATE_TIME).attr('datetime')?.match(/^20\d{2}-\d{2}-\d{2}$/)?.[0]
      ?? (day ? listedDate(day[1]!, Number(day[2]), { year: day[3] ? Number(day[3]) : undefined }, options.now) : undefined)
    if (!title || !sourceUrl || !date) {
      if (sourceUrl) options.unread.push(sourceUrl)
      continue
    }
    readable++
    const categories = [...(item.attr('class') ?? '').matchAll(/(?:^|\s)cat_([\w-]+)/g)].map(match => match[1]!)
    if (categories.some(name => SKIP.test(name)) && !(categories.includes(EXHIBIT) && !/\bcall\b/i.test(title))) continue

    const clock = clockTime(starts)
    // A show of art that runs for weeks is entered as starting at midnight
    const timed = clock && !(clock === '00:00' && item.find('.tribe-event-date-end').length > 0)
    const startsAt = atVenue(date, timed ? clock : PLACEHOLDER_TIME, options.timezone)
    if (!inWindow(startsAt, options)) continue
    const end = timed ? clockTime(item.find('.tribe-event-time').first().text()) : undefined
    const endsAt = end ? atVenue(date, end, options.timezone) : undefined
    const about = item.find('.tribe-events-calendar-list__event-description p').toArray().map(line => clean($(line).text())).filter(Boolean)
    const picture = item.find('img').first()
    events.push({
      title,
      description: about.length > 0 ? `<p>${about.map(line => asHtml(line)).join('</p>\n<p>')}</p>` : undefined,
      startsAt,
      startTimeUnknown: timed ? undefined : true,
      endsAt: endsAt && endsAt > startsAt ? endsAt : undefined,
      yearGiven: true,
      dateIsLocal: true,
      genres: categories.length > 0 ? categories.map(named) : undefined,
      sourceUrl,
      // Each date of a series has the date in its address
      sourceEventId: `${options.idPrefix}-${new URL(sourceUrl).pathname.split('/').filter(Boolean).slice(1).join('-')}`,
      imageUrl: parseUrl(picture.attr('data-lazy-src') ?? picture.attr('src'))?.href,
    })
  }
  mustHaveRead(readable, 'events')
  return events
}

export class MilfordArtsCouncilScraper extends ListScraper {
  constructor() {
    super(milfordArtsCouncilConfig, parseMilfordArts)
  }

  protected override nextPage(html: string, options: ReadOptions): string | undefined {
    const $ = cheerio.load(html)
    // Weekly groups go on for years, so stop once past the dates wanted
    const last = $(DATE_TIME).last().attr('datetime')
    this.endedEarly = false
    if (last && new Date(last) > options.until) return undefined
    const next = linkOnPage($('a.tribe-events-c-nav__next').first().attr('href'), options.pageUrl)
    if (next && /^https:\/\/milfordarts\.org\/events\/list\/page\/\d+\/$/.test(next)) return next
    // The real end looks the same as a link that could not be found
    this.endedEarly = true
    return undefined
  }
}
