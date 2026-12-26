import { Buffer } from 'node:buffer'
import { formatInTimeZone } from 'date-fns-tz'
import { decodeHtmlEntitiesOnce } from './html'

/**
 * Builds iCalendar (RFC 5545) text for the venue and personal calendar feeds
 * and the single-event download. Pure: everything it needs is passed in.
 */

export const DEFAULT_CALENDAR_TIMEZONE = 'America/New_York'

const DEFAULT_LENGTH_MS = 3 * 60 * 60 * 1000
const DESCRIPTION_LIMIT = 500
// How much of a field is read before it is cut to its limit
const RAW_TEXT_LIMIT = 2000
const TITLE_LIMIT = 200
const LOCATION_LIMIT = 300
const FIRST_YEAR = 1970
const LAST_YEAR = 2100
const MAX_LINE_OCTETS = 75

export interface IcalVenue {
  name: string
  address?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
}

export interface IcalEvent {
  id: string
  slug: string
  title: string
  startsAt: Date
  endsAt?: Date | null
  /** Only the day is known: written as an all-day entry */
  startTimeUnknown: boolean
  isCancelled: boolean
  updatedAt: Date
  summary?: string | null
  description?: string | null
  /** The time zone of the event's area, which decides its local day */
  timezone: string
  venue?: IcalVenue | null
  locationName?: string | null
  locationAddress?: string | null
  locationCity?: string | null
  locationState?: string | null
}

export interface IcalCalendar {
  /** A feed has a name and tells the calendar how often to look again; a one-event file has neither */
  name?: string
  timezone: string
  /** The site's address, with or without a trailing slash */
  siteUrl: string
  now: Date
  events: IcalEvent[]
}

/**
 * A TEXT value: backslash, semicolon and comma escaped, every line break
 * written as \n, and other control characters removed, so the value always
 * stays on its own line.
 */
export function escapeText(text: string): string {
  return withoutOddCharacters(text.replace(/\r\n|[\r\n\u2028\u2029]/g, '\n').replace(/\t/g, ' '))
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
}

/**
 * Fold a content line so no line is longer than 75 octets. Continuation lines
 * start with a space, which counts toward their length. Whole characters only.
 */
export function foldLine(line: string): string {
  if (Buffer.byteLength(line) <= MAX_LINE_OCTETS) return line

  const lines: string[] = []
  let current = ''
  let octets = 0
  for (const character of line) {
    const size = Buffer.byteLength(character)
    if (octets + size > MAX_LINE_OCTETS) {
      lines.push(current)
      current = ' '
      octets = 1
    }
    current += character
    octets += size
  }
  lines.push(current)
  return lines.join('\r\n')
}

const BLOCK_ENDS = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'blockquote', 'section', 'article'])
const CELL_ENDS = new Set(['td', 'th'])
const UNREAD = new Set(['script', 'style'])

/**
 * Remove tags in one pass over the text. Line breaks and the ends of blocks
 * become new lines, table cells are spaced apart, and what a script or style
 * element contains goes with it. A "<" that does not start a tag is text.
 */
function withoutTags(text: string): string {
  const lastClose = text.lastIndexOf('>')
  const parts: string[] = []
  let textStart = 0
  let at = 0

  while (at < lastClose) {
    const open = text.indexOf('<', at)
    if (open === -1 || open >= lastClose) break
    if (!/[A-Za-z/!]/.test(text[open + 1] ?? '')) {
      at = open + 1
      continue
    }

    const close = text.indexOf('>', open)
    const [, slash, name = ''] = /^<(\/?)([A-Za-z0-9]*)/.exec(text.slice(open, open + 20)) ?? []
    const tag = name.toLowerCase()
    parts.push(text.slice(textStart, open))
    at = close + 1

    if (tag === 'br' || (slash && BLOCK_ENDS.has(tag))) {
      parts.push('\n')
    } else if (slash && CELL_ENDS.has(tag)) {
      parts.push(' ')
    } else if (!slash && UNREAD.has(tag)) {
      const end = new RegExp(`</${tag}`, 'gi')
      end.lastIndex = at
      const ended = end.exec(text)
      const endClose = ended ? text.indexOf('>', ended.index) : -1
      at = endClose === -1 ? text.length : endClose + 1
    }
    textStart = at
  }

  parts.push(text.slice(textStart))
  return parts.join('')
}

/** Characters no text field should carry: controls other than new line and tab, and halves of a character. */
function withoutOddCharacters(text: string): string {
  return text
    .replace(/\p{Cs}/gu, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')
}

/**
 * Listing text as plain text: tags removed, entities decoded once, odd
 * characters dropped, spacing tidied. Reads only the start of long text;
 * nothing longer than that survives the cuts made afterwards.
 */
export function plainText(text: string): string {
  return withoutOddCharacters(decodeHtmlEntitiesOnce(withoutTags(text.slice(0, RAW_TEXT_LIMIT))))
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * Text cut to a limit, at a word where there is one, with a mark that it was
 * cut. A character and whatever combines with it are kept or dropped together.
 */
export function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text

  let end = 0
  for (const { segment, index } of graphemes.segment(text)) {
    if (index + segment.length > limit) break
    end = index + segment.length
  }
  const kept = text.slice(0, end)
  const lastBreak = kept.search(/\s\S*$/)
  return `${(lastBreak > limit / 2 ? kept.slice(0, lastBreak) : kept).trimEnd()}…`
}

/** The short summary if there is one, else the description: plain text, cut to length. */
export function plainDescription(summary?: string | null, description?: string | null): string {
  for (const text of [summary, description]) {
    const plain = text ? plainText(text) : ''
    if (plain) return truncate(plain, DESCRIPTION_LIMIT)
  }
  return ''
}

function utc(date: Date): string {
  return `${date.toISOString().replace(/[-:]/g, '').split('.')[0]}Z`
}

/** A real date in the years calendar programs and this format handle. */
function writable(date: Date): boolean {
  const year = date.getUTCFullYear()
  return !Number.isNaN(year) && year >= FIRST_YEAR && year <= LAST_YEAR
}

const knownTimezones = new Map<string, boolean>()

function isKnownTimezone(timezone: string): boolean {
  let known = knownTimezones.get(timezone)
  if (known === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone })
      known = true
    } catch {
      known = false
    }
    knownTimezones.set(timezone, known)
  }
  return known
}

function timezoneName(timezone: string): string {
  return typeof timezone === 'string' && /^[A-Za-z0-9_+\-/]+$/.test(timezone) && isKnownTimezone(timezone)
    ? timezone
    : DEFAULT_CALENDAR_TIMEZONE
}

function location(event: IcalEvent): string {
  const place = event.venue
    ? [event.venue.name, event.venue.address, event.venue.city, [event.venue.state, event.venue.postalCode].filter(Boolean).join(' ')]
    : [event.locationName, event.locationAddress, event.locationCity, event.locationState]
  return truncate(place.map(part => part?.slice(0, RAW_TEXT_LIMIT).trim()).filter(Boolean).join(', '), LOCATION_LIMIT)
}

export function eventPageUrl(siteUrl: string, slug: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/events/${encodeURIComponent(slug)}`
}

/** The lines of one entry, or none for an event whose dates cannot be written. */
function eventLines(event: IcalEvent, calendar: IcalCalendar): string[] {
  if (![event.startsAt, event.updatedAt, ...(event.endsAt ? [event.endsAt] : [])].every(writable)) return []

  const url = eventPageUrl(calendar.siteUrl, event.slug)
  const lines = [
    'BEGIN:VEVENT',
    `UID:${event.id.replace(/[^A-Za-z0-9_-]/g, '')}@aroundhere.live`,
    `DTSTAMP:${utc(calendar.now)}`,
    `LAST-MODIFIED:${utc(event.updatedAt)}`,
  ]

  if (event.startTimeUnknown) {
    const timezone = timezoneName(event.timezone)
    const day = formatInTimeZone(event.startsAt, timezone, 'yyyy-MM-dd')
    const nextDay = new Date(`${day}T00:00:00Z`)
    nextDay.setUTCDate(nextDay.getUTCDate() + 1)
    lines.push(
      `DTSTART;VALUE=DATE:${day.replaceAll('-', '')}`,
      `DTEND;VALUE=DATE:${nextDay.toISOString().slice(0, 10).replaceAll('-', '')}`,
    )
  } else {
    const end = event.endsAt && event.endsAt > event.startsAt
      ? event.endsAt
      : new Date(event.startsAt.getTime() + DEFAULT_LENGTH_MS)
    lines.push(`DTSTART:${utc(event.startsAt)}`, `DTEND:${utc(end)}`)
  }

  const title = truncate(plainText(event.title).replace(/\n+/g, ' '), TITLE_LIMIT)
  const saysCancelled = /^cancell?ed\b/i.test(title)
  lines.push(`SUMMARY:${escapeText(event.isCancelled && !saysCancelled ? `Cancelled: ${title}` : title)}`)

  const where = location(event)
  if (where) lines.push(`LOCATION:${escapeText(where)}`)

  const about = plainDescription(event.summary, event.description)
  lines.push(
    `DESCRIPTION:${escapeText(about ? `${about}\n\n${url}` : url)}`,
    `URL:${url}`,
    `STATUS:${event.isCancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
  )
  return lines
}

/** The whole calendar, CRLF line endings, events in the order given. */
export function buildCalendar(calendar: IcalCalendar): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AroundHere//Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...(calendar.name === undefined
      ? []
      : [
          `X-WR-CALNAME:${escapeText(truncate(calendar.name.slice(0, RAW_TEXT_LIMIT), TITLE_LIMIT))}`,
          `X-WR-TIMEZONE:${timezoneName(calendar.timezone)}`,
          'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
          'X-PUBLISHED-TTL:PT6H',
        ]),
    ...calendar.events.flatMap((event) => {
      // One row that cannot be written is left out; the rest of the feed still goes
      try {
        return eventLines(event, calendar)
      } catch {
        return []
      }
    }),
    'END:VCALENDAR',
  ]
  return `${lines.map(foldLine).join('\r\n')}\r\n`
}
