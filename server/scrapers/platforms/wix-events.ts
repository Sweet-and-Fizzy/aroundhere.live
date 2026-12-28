import type { ScrapedEvent, ScraperConfig } from '../types'
import { statedAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { priceRange } from '../utils/price'
import { formatInTimeZone } from 'date-fns-tz'
import { asHtml, clean, clockTime, doorsBefore, inWindow, linkOnPage, ListScraper, mustHaveRead, type ReadOptions } from './list-scraper'

/**
 * A page with the Wix Events list. Wix puts the list's data in the page, so
 * nothing beyond the page people see is asked for.
 */

interface WixEvent {
  id?: string
  title?: string
  slug?: string
  // 0 is coming up, 1 is on now; the rest are over or off
  status?: number
  description?: string
  mainImage?: { url?: string }
  scheduling?: { config?: { scheduleTbd?: boolean; startDate?: string; endDate?: string } }
}

const LIST = '"events":{"events":['

/** The JSON object that starts at `from`. */
function objectAt(text: string, from: number): unknown {
  let depth = 0
  let quoted = false
  for (let i = from; i < text.length; i++) {
    const character = text[i]
    if (quoted) {
      if (character === '\\') i++
      else if (character === '"') quoted = false
    } else if (character === '"') quoted = true
    else if (character === '{') depth++
    else if (character === '}' && --depth === 0) return JSON.parse(text.slice(from, i + 1))
  }
  throw new Error('The list of events is cut off')
}

export function parseWixEvents(html: string, options: ReadOptions): ScrapedEvent[] {
  const start = html.indexOf(LIST)
  if (start < 0) throw new Error('Page has no list of events')
  const list = objectAt(html, start + '"events":'.length) as { events: WixEvent[]; hasMore?: boolean }
  if (list.hasMore) throw new Error('There are more events than the page shows; not saving part of them')

  const events: ScrapedEvent[] = []
  let readable = 0
  for (const item of list.events) {
    const title = clean(item.title ?? '')
    if (!item.id || !title || !item.slug) {
      if (item.id) options.unread.push(`${options.idPrefix}-wix-${item.id}`)
      continue
    }
    readable++
    const when = item.scheduling?.config
    if (when?.scheduleTbd || (item.status ?? 0) > 1) continue
    const startsAt = new Date(when?.startDate ?? NaN)
    if (isNaN(startsAt.getTime())) {
      options.unread.push(`${options.idPrefix}-wix-${item.id}`)
      continue
    }
    if (!inWindow(startsAt, options)) continue
    const text = item.description?.trim() ?? ''
    const endsAt = new Date(when?.endDate ?? NaN)
    const prices = text.split('\n').filter(line => !/\bpriz|\bgift card|\bwin\b/i.test(line)).flatMap(line => [...line.matchAll(/\$(\d+(?:\.\d{2})?)/g)]).map(match => Number(match[1]))
    events.push({
      title,
      description: text.length >= 20 ? asHtml(text).replace(/\s*\n\s*/g, '<br>\n') : undefined,
      startsAt,
      doorsAt: doorsBefore(startsAt, formatInTimeZone(startsAt, options.timezone, 'yyyy-MM-dd'), clockTime(text.match(/doors[^|\n]*/i)?.[0]), options.timezone),
      endsAt: endsAt > startsAt ? endsAt : undefined,
      yearGiven: true,
      ageRestriction: statedAge(text),
      coverCharge: priceRange(prices),
      sourceUrl: linkOnPage(`/event-details/${item.slug}`, options.pageUrl) ?? options.pageUrl,
      sourceEventId: `${options.idPrefix}-wix-${item.id}`,
      imageUrl: parseUrl(item.mainImage?.url)?.href,
    })
  }
  mustHaveRead(readable, 'events')
  return events
}

export abstract class WixEventsScraper extends ListScraper {
  constructor(config: ScraperConfig) {
    super(config, parseWixEvents)
  }
}
