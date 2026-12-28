import * as cheerio from 'cheerio'
import { fromZonedTime } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent, ScraperConfig, ScraperResult } from '../types'
import { decodeHtmlEntities } from '../../utils/html'
import { statedAge } from '../utils/ages'
import { parseUrl } from '../utils/links'
import { detailPages } from '../utils/detail-pages'
import { politeFetchText } from '../utils/polite-fetch'

/**
 * Arts at the Armory, Somerville, MA. WordPress with Events Manager, whose
 * calendar file has every event with its text and picture. The file drops links,
 * so events that have a ticket button have it read from their own page.
 */

export const artsAtTheArmoryConfig: ScraperConfig = {
  id: 'arts-at-the-armory',
  name: 'Arts at the Armory',
  venueSlug: 'arts-at-the-armory',
  url: 'https://artsatthearmory.org/upcoming-events/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

const CALENDAR_URL = 'https://artsatthearmory.org/events.ics'
const WINDOW_DAYS = 180
// Event pages opened in one run, the soonest events first
const MOST_EVENT_PAGES = 40
const HOUR_MS = 60 * 60 * 1000

const SKIP_TITLE = /\bworkshop\b|\bblood drive\b|\bprivate (?:event|party)\b/i
// Rooms and the site's own labels, filed with the kinds of event
const NOT_GENRES = /^(?:cafe|performance hall|main calendar|event type|special event|sold out|spotlight.*|b\d .*|not 2b|mezzanine|side lawn)$/i

const TIME = String.raw`(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b`

export interface ArmoryOptions {
  timezone: string
  idPrefix: string
  now: Date
  // Events after this are left out
  until: Date
  // Filled with the listings that could not be read
  unread?: string[]
}

export interface ArmoryItem {
  event: ScrapedEvent
  // The text had a "Get tickets" button, whose link is on the event's page
  hasTicketLink: boolean
}

/** One calendar entry's fields; the first of each. */
function readFields(entry: string): Map<string, string> {
  const fields = new Map<string, string>()
  for (const line of entry.split(/\r?\n/)) {
    const match = line.match(/^([A-Z-]+)(?:;[^:]*)?:(.*)$/)
    if (match && !fields.has(match[1]!)) fields.set(match[1]!, match[2]!)
  }
  return fields
}

function unescapeText(value: string): string {
  return decodeHtmlEntities(value.replace(/\\([\\,;nN])/g, (_, char: string) => (/n/i.test(char) ? '\n' : char))).replace(/\u00a0/g, ' ')
}

function cleanText(text: string): string {
  return text
    // The house notes under every Performance Hall event
    .replace(/Arts at the Armory serves delicious[\s\S]*$/, '')
    .replace(/\$\('#getTixButton'\)\.click\([\s\S]*?\n\s*\}\);/g, '')
    .replace(/^[ \t]*get (?:your )?tickets(?: now| here)?!?[ \t]*$/gim, '')
    .split('\n').map(line => line.trimEnd()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The start of the show, or the doors, on `day`, where a phrase of the text gives it. */
function labelledTime(phrases: string[], label: RegExp, not: RegExp | undefined, day: string, timezone: string): Date | undefined {
  for (const phrase of phrases) {
    if (!label.test(phrase) || not?.test(phrase)) continue
    const time = phrase.match(new RegExp(TIME, 'i'))
    if (!time) continue
    const hours = (Number(time[1]) % 12) + (time[3]!.toLowerCase() === 'p' ? 12 : 0)
    return fromZonedTime(`${day}T${String(hours).padStart(2, '0')}:${time[2] ?? '00'}:00`, timezone)
  }
  return undefined
}

function findCover(lines: string[]): string | undefined {
  for (const line of lines) {
    if (/^this (?:event|show) is free\b/i.test(line)) return 'Free'
    const price = line.match(/^(?:tickets?|admission|cover|how much|cost|price)\s*:\s*(\$\d[^.(?]*)/i)?.[1]?.trim()
    if (price && price.length <= 60) return price
  }
  return undefined
}

/**
 * The events in the calendar file. Throws when it is not a whole calendar or no
 * event in it can be read: an empty answer would take the venue's saved events
 * down. Exported for testing.
 */
export function parseArmoryCalendar(ics: string, options: ArmoryOptions): ArmoryItem[] {
  if (!/^\s*BEGIN:VCALENDAR/.test(ics) || !/END:VCALENDAR\s*$/.test(ics)) throw new Error('The answer is not a calendar, or not all of one')

  // A long line goes on after a line break and a space
  const entries = ics.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)
  const items: ArmoryItem[] = []
  let readable = 0
  for (const entry of entries) {
    const fields = readFields(entry)
    const clock = (name: string) => fields.get(name)?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/)
    const at = (time: RegExpMatchArray) => fromZonedTime(`${time[1]}-${time[2]}-${time[3]}T${time[4]}:${time[5]}:00`, options.timezone)
    const uid = fields.get('UID')?.match(/^(\d+)@/)?.[1]
    const url = parseUrl(fields.get('URL'))
    const listed = clock('DTSTART')
    const title = unescapeText(fields.get('SUMMARY') ?? '').replace(/^\s*\[sold out\]\s*/i, '').replace(/\s+/g, ' ').trim()
    if (!uid || !url || !listed || !title) {
      if (uid) options.unread?.push(`${options.idPrefix}-em-${uid}`)
      continue
    }
    readable++

    const categories = (fields.get('CATEGORIES') ?? '').split(',').map(name => unescapeText(name).trim()).filter(Boolean)
    if (SKIP_TITLE.test(title) || categories.includes('Class')) continue

    const rawText = unescapeText(fields.get('DESCRIPTION') ?? '')
    const description = cleanText(rawText)
    const lines = description.split('\n').map(line => line.trim()).filter(Boolean)

    // Many concerts are listed at the time the doors open, with the show's own time in the text
    const day = `${listed[1]}-${listed[2]}-${listed[3]}`
    // Only a line with several times needs taking apart
    const phrases = lines.flatMap(line => ([...line.matchAll(new RegExp(TIME, 'gi'))].length > 1 ? line.split(/\s*\|\s*|\.\s+/) : [line]))
    const doors = labelledTime(phrases, /\bdoors?\b/i, undefined, day, options.timezone)
    const show = labelledTime(phrases, /\b(?:begins?|starts?)\b|\bshow\s*$|\bshow ?time\b/i, /\bdoors?\b/i, day, options.timezone)
    const listedAt = at(listed)
    let startsAt = listedAt
    if (doors?.getTime() === listedAt.getTime() && show && show > listedAt && show.getTime() - listedAt.getTime() <= 3 * HOUR_MS) startsAt = show
    if (startsAt < options.now || startsAt > options.until) continue

    const end = clock('DTEND')
    const endsAt = end ? at(end) : undefined
    const genres = categories.filter(name => !NOT_GENRES.test(name))
    items.push({
      hasTicketLink: /^\s*get (?:your )?tickets\b/im.test(rawText),
      event: {
        title,
        description: description.length >= 20 ? description : undefined,
        startsAt,
        yearGiven: true,
        dateIsLocal: true,
        endsAt: endsAt && endsAt > startsAt ? endsAt : undefined,
        doorsAt: doors && doors < startsAt && startsAt.getTime() - doors.getTime() <= 3 * HOUR_MS ? doors : undefined,
        ageRestriction: statedAge(description),
        coverCharge: findCover(lines),
        sourceUrl: url.href,
        // Each date of a series is an event of its own here
        sourceEventId: `${options.idPrefix}-em-${uid}`,
        imageUrl: parseUrl(fields.get('ATTACH'))?.href,
        genres: genres.length > 0 ? genres : undefined,
      },
    })
  }
  if (readable === 0) throw new Error('The events in the calendar could not be read')
  return items.sort((a, b) => a.event.startsAt.getTime() - b.event.startsAt.getTime())
}

/** Where an event page's ticket button leads. Exported for testing. */
export function parseArmoryTicketLink(html: string): string | undefined {
  return parseUrl(cheerio.load(html)('a#getTixButton, a.ticketbutton').first().attr('href'))?.href
}

export class ArtsAtTheArmoryScraper implements BaseScraper {
  config = artsAtTheArmoryConfig

  async scrape(): Promise<ScraperResult> {
    const startTime = Date.now()
    const errors: string[] = []
    const failedUrls: string[] = []
    let events: ScrapedEvent[] = []
    try {
      const now = new Date()
      const items = parseArmoryCalendar(await politeFetchText(CALENDAR_URL, 'text/calendar'), {
        timezone: this.config.timezone,
        idPrefix: this.config.id,
        now,
        unread: failedUrls,
        until: new Date(now.getTime() + WINDOW_DAYS * 24 * HOUR_MS),
      })
      const ticketed = items.filter(item => item.hasTicketLink)
      let failed = 0
      const readPage = detailPages(this.config.url)
      for (const { event } of ticketed.slice(0, MOST_EVENT_PAGES)) {
        try {
          event.ticketUrl = parseArmoryTicketLink(await readPage(event.sourceUrl))
        } catch {
          // The event is still good without its ticket link
          failed++
        }
      }
      events = items.map(item => item.event)
      console.log(`[${this.config.name}] Scraped ${events.length} events; ${Math.min(ticketed.length, MOST_EVENT_PAGES)} of ${ticketed.length} ticket pages opened, ${failed} failed`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(message)
      console.error(`[${this.config.name}] Scrape error:`, message)
    }
    return { success: errors.length === 0, events, errors, failedUrls, scrapedAt: new Date(), duration: Date.now() - startTime }
  }
}
