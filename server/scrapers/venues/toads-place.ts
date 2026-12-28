import * as cheerio from 'cheerio'
import type { ScrapedEvent, ScraperConfig } from '../types'
import { parseAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { pageLines } from '../utils/page-times'
import { priceRange } from '../utils/price'
import { atVenue, clean, clockTime, doorsBefore, inWindow, listedDate, ListScraper, mustHaveRead, type ReadOptions } from '../platforms/list-scraper'

/** Toad's Place, New Haven, CT. The home page lists every show, with the date in pieces and no year. */
export const toadsPlaceConfig: ScraperConfig = {
  id: 'toads-place',
  name: 'Toad\'s Place',
  venueSlug: 'toads-place',
  url: 'https://www.toadsplace.com/',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const PRESENTER = /^[^:]{2,40}\bpresents:\s*/i
const ABOUT_ENTRY = /tickets? from:|^doors\b|^show\b|^all ages$|^\d{2}\s*\+$/i

export function parseToadsPlace(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  const events: ScrapedEvent[] = []
  let readable = 0
  for (const element of $('.et_pb_row').toArray()) {
    const row = $(element)
    const ticketUrl = parseUrl(row.find('a.et_pb_button[href*="etix.com/ticket/p/"]').first().attr('href'))?.href
    const id = ticketUrl?.match(/\/ticket\/p\/(\d+)/)?.[1]
    if (!id) continue

    const title = clean(row.find('.et_pb_text_inner h3').first().text()).replace(PRESENTER, '')
    const [month, weekday] = row.find('.et_pb_blurb_description p').toArray().map(part => clean($(part).text()))
    const date = month && weekday ? listedDate(month, Number(clean(row.find('.et_pb_module_header').first().text())), { weekday }, options.now) : undefined
    const text = row.find('.et_pb_text_inner').first().clone()
    text.find('h3').first().remove()
    const lines = pageLines(text.html() ?? '')
    const times = lines.join(' | ')
    const doors = clockTime(times.match(/\bdoors\b[^|]*/i)?.[0])
    // A dance party gives only when the doors open
    const start = clockTime(times.match(/\bshow\s*:?\s*\d[^|]*/i)?.[0]) ?? doors
    if (!title || !date || !start) {
      options.unread.push(`${options.idPrefix}-etix-${id}`)
      continue
    }
    readable++
    const startsAt = atVenue(date, start, options.timezone)
    if (!inWindow(startsAt, options)) continue
    const about = lines.filter(line => !ABOUT_ENTRY.test(line)).map(line => line.replace(/^=\s*|\s*=$/g, ''))
    const prices = lines.filter(line => /tickets? from:/i.test(line)).flatMap(line => [...line.matchAll(/\$(\d+(?:\.\d{2})?)/g)]).map(match => Number(match[1]))
    events.push({
      title,
      description: about.length > 0 ? about.map(line => $('<i>').text(line).html()).join('<br>\n') : undefined,
      startsAt,
      doorsAt: doorsBefore(startsAt, date, doors, options.timezone),
      dateIsLocal: true,
      ageRestriction: parseAge(lines.find(line => /^(?:all ages|\d{2}\s*\+)/i.test(line))),
      coverCharge: priceRange(prices),
      ticketUrl,
      sourceUrl: options.pageUrl,
      sourceEventId: `${options.idPrefix}-etix-${id}`,
      imageUrl: parseUrl(row.find('img').first().attr('src'))?.href,
    })
  }
  mustHaveRead(readable)
  return events
}

export class ToadsPlaceScraper extends ListScraper {
  constructor() {
    super(toadsPlaceConfig, parseToadsPlace)
  }
}
