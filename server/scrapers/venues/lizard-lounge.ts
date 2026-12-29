import * as cheerio from 'cheerio'
import { formatInTimeZone } from 'date-fns-tz'
import type { ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { asHtml, clean, inWindow, linkOnPage, ListScraper, type ReadOptions } from '../platforms/list-scraper'
import { priceRange } from '../utils/price'
import { decodeHtmlEntities, stripHtmlTags } from '../../utils/html'

/**
 * Lizard Lounge, Cambridge, MA. WordPress with The Events Calendar, but the
 * plugin's own feed (see platforms/tribe.ts) times out on this site. Its month
 * pages open, though later months sometimes do not, so those are read as far as
 * they go. Events keep the ids the feed would give them.
 */
export const lizardLoungeConfig: ScraperConfig = {
  id: 'lizard-lounge',
  name: 'Lizard Lounge',
  venueSlug: 'lizard-lounge',
  url: 'https://lizardloungeclub.com/calendar/',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // Every page says "Lizard Lounge is a 21+ club"
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

const MONTHS_AHEAD = 5
// The club once typed an end a month late
const LONGEST_SHOW_MS = 24 * 60 * 60 * 1000
// The club posts its dark nights as listings
const DARK_NIGHT = /^\s*no events? tonight\b/i

interface Listing {
  '@type'?: string
  'name'?: string
  'description'?: string
  'image'?: string
  'url'?: string
  'eventStatus'?: string
  'startDate'?: string
  'endDate'?: string
  'offers'?: { price?: string | number }
}

/** The start of the listing's text, which the page cuts off with "[...]". */
function about(listing: Listing): string | undefined {
  const text = clean(decodeHtmlEntities(stripHtmlTags(decodeHtmlEntities(listing.description ?? ''))).replace(/\\n/g, ' ').replace(/\\(['"])/g, '$1'))
    .replace(/\s*\[(?:\.{3}|…)\]$/, '…')
  return text.length >= 20 ? asHtml(text) : undefined
}

/** "$12.00", "$10.00 - $30.00", "Free - $20.00" or a bare number, as amounts. */
function prices(listing: Listing): number[] {
  const text = String(listing.offers?.price ?? '').replaceAll(',', '').trim()
  const amounts = /^\d+(?:\.\d+)?$/.test(text) ? [text] : text.match(/\bfree\b|\$\s*\d+(?:\.\d+)?/gi) ?? []
  return amounts.map(amount => /free/i.test(amount) ? 0 : Number(amount.replace('$', '')))
}

export function parseLizardLounge(html: string, options: ReadOptions): ScrapedEvent[] {
  const $ = cheerio.load(html)
  // A month with nothing on still has its days
  // The site can hand out an old copy, which just after the month turns shows the month before.
  // Its missing shows would look taken down.
  const month = options.pageUrl.match(/\/month\/(\d{4}-\d{2})\//)?.[1] ?? formatInTimeZone(options.now, options.timezone, 'yyyy-MM')
  if ($(`[aria-labelledby="tribe-events-calendar-day-${month}-15"]`).length === 0) throw new Error(`No calendar for ${month} on ${options.pageUrl}`)

  const ids = new Map<string, string>()
  // On the calendar, with no details found yet
  const missing = new Set<string>()
  // One lasting past midnight is drawn differently, as a bar across its days
  for (const article of $('article.tribe-events-calendar-month__calendar-event, article.tribe-events-calendar-month__multiday-event').toArray()) {
    const id = $(article).attr('class')?.match(/\bpost-(\d+)\b/)?.[1]
    const links = $(article).find('a[href*="/event/"]')
    const link = linkOnPage(links.first().attr('href'), options.pageUrl)
    if (!id || !link) continue
    ids.set(link, id)
    if (!links.toArray().some(a => DARK_NIGHT.test($(a).text()))) missing.add(link)
  }

  const events: ScrapedEvent[] = []
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    const data = JSON.parse($(script).text()) as unknown
    for (const listing of (Array.isArray(data) ? data : [data]) as Listing[]) {
      if (listing['@type'] !== 'Event') continue
      const title = clean(decodeHtmlEntities(listing.name ?? ''))
      const sourceUrl = linkOnPage(listing.url, options.pageUrl)
      const id = sourceUrl && ids.get(sourceUrl)
      const startsAt = new Date(listing.startDate ?? NaN)
      if (!title || !id || isNaN(startsAt.getTime())) {
        if (sourceUrl) missing.add(sourceUrl)
        continue
      }
      missing.delete(sourceUrl)
      if (DARK_NIGHT.test(title) || /cancel/i.test(listing.eventStatus ?? '') || !inWindow(startsAt, options)) continue
      const endsAt = new Date(listing.endDate ?? NaN)
      events.push({
        title,
        description: about(listing),
        startsAt,
        endsAt: endsAt > startsAt && endsAt.getTime() - startsAt.getTime() <= LONGEST_SHOW_MS ? endsAt : undefined,
        yearGiven: true,
        coverCharge: priceRange(prices(listing)),
        ticketUrl: listing.offers ? sourceUrl : undefined,
        sourceUrl,
        sourceEventId: `${options.idPrefix}-tribe-${id}`,
        imageUrl: linkOnPage(listing.image, options.pageUrl),
      })
    }
  }
  options.unread.push(...missing)
  return events
}

export class LizardLoungeScraper extends ListScraper {
  constructor() {
    super(lizardLoungeConfig, parseLizardLounge)
  }

  override async scrape(): Promise<ScraperResult> {
    const [year, month] = formatInTimeZone(new Date(), this.config.timezone, 'yyyy-MM').split('-').map(Number) as [number, number]
    const later = Array.from({ length: MONTHS_AHEAD }, (_, i) => new Date(Date.UTC(year, month + i)).toISOString().slice(0, 7))
    this.pages = [this.config.url, ...later.map(name => `https://lizardloungeclub.com/events/month/${name}/`)]
    const result = await super.scrape()
    if (result.success && result.events.length === 0 && result.failedUrls?.length) {
      return { ...result, success: false, errors: ['No show on the calendar could be read'] }
    }
    return result
  }

  protected override mayBeMissing(pageUrl: string): boolean {
    return pageUrl !== this.config.url
  }
}
