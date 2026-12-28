import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { parseUrl } from '../utils/links'
import { atVenue, clean, clockTime, inWindow, linkOnPage, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/** Black-eyed Sally's, Hartford, CT. WordPress with Modern Events Calendar. The data for search engines has times five hours off, so this reads the times shown to people. */
export const blackEyedSallysConfig: ScraperConfig = {
  id: 'black-eyed-sallys',
  name: 'Black-eyed Sally\'s',
  venueSlug: 'black-eyed-sallys',
  url: 'https://blackeyedsallys.com/live-music/',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export function parseBlackEyedSallys(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('article.mec-event-article').toArray()) {
    const night = $(element)
    const link = night.find('.mec-event-title a').first()
    const title = clean(link.text())
    const sourceUrl = linkOnPage(link.attr('href'), options.pageUrl)
    // The month group it sits in, "mec-toggle-202701-mec1", has the year
    const year = night.attr('class')?.match(/\bmec-toggle-(20\d{2})\d{2}\b/)?.[1]
    const day = clean(night.find('.mec-start-date-label').first().text()).match(/^(\d{1,2}) ([A-Z][a-z]+)/i)
    const date = day && year ? listedDate(day[2]!, Number(day[1]), { year: Number(year) }, options.now) : undefined
    const start = clockTime(night.find('.mec-start-time').first().text())
    if (!title || !sourceUrl || !date || !start) {
      if (sourceUrl) options.unread.push(sourceUrl)
      continue
    }
    readable++
    const startsAt = atVenue(date, start, options.timezone)
    if (!inWindow(startsAt, options)) continue
    const end = clockTime(night.find('.mec-end-time').first().text())
    // One in the small hours is the next morning's
    const endDate = end && end < start && end < '06:00' ? new Date(Date.parse(date) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10) : date
    const endsAt = end ? atVenue(endDate, end, options.timezone) : undefined
    const about = clean(night.find('.mec-event-description').first().text())
    events.push({
      title,
      description: about.length >= 20 ? $('<i>').text(about).html()! : undefined,
      startsAt,
      endsAt: endsAt && endsAt > startsAt ? endsAt : undefined,
      yearGiven: true,
      dateIsLocal: true,
      sourceUrl,
      // A weekly night has one address for all its dates
      sourceEventId: `${options.idPrefix}-${new URL(sourceUrl).pathname.split('/').filter(Boolean).at(-1)}-${date}`,
      // The list has a small square cut from the picture
      imageUrl: parseUrl(night.find('img').first().attr('src')?.replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, ''))?.href,
    })
  }
  mustHaveRead(readable)
  return events
}

export class BlackEyedSallysScraper extends ListScraper {
  // A dozen, with a button for more
  protected override showsOnlyTheNext = true

  constructor() {
    super(blackEyedSallysConfig, parseBlackEyedSallys)
  }
}
