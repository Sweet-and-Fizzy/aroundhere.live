/**
 * Rules for the event page that are worth testing on their own.
 */

interface CameFrom {
  venue?: { name: string, slug: string } | null
  eventArtists?: Array<{ artist: { name: string, slug: string } }>
}

/**
 * What the way back at the top of an event says, given the path the router
 * recorded as the previous page: the events list, this event's venue or artist,
 * or the visitor's saved events. It then behaves like the browser's back button.
 * Null for anywhere else, where the page links to all events instead.
 */
export function wayBack(backPath: string | null | undefined, event: CameFrom | null | undefined): string | null {
  const path = backPath?.split(/[?#]/)[0]
  if (!path) return null
  if (path === '/') return 'Back to events'
  if (path === '/account/saved') return 'Back to saved events'
  const pages = [
    ...(event?.venue ? [{ path: `/venues/${event.venue.slug}`, name: event.venue.name }] : []),
    ...(event?.eventArtists ?? []).map(({ artist }) => ({ path: `/artists/${artist.slug}`, name: artist.name })),
  ]
  const page = pages.find(page => page.path === path)
  return page ? `Back to ${page.name}` : null
}

function plain(text: string): string {
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * The description already says what the one-line summary says when it holds
 * the summary, so the page shows only the description. A summary that holds
 * the description says more, and stays.
 */
export function sayTheSame(summary: string | null | undefined, description: string | null | undefined): boolean {
  if (!summary || !description) return false
  const a = plain(summary)
  const b = plain(description)
  if (!a || !b) return false
  return b.includes(a)
}

export const AGES: Record<string, string> = {
  ALL_AGES: 'All ages',
  SIXTEEN_PLUS: '16+',
  EIGHTEEN_PLUS: '18+',
  TWENTY_ONE_PLUS: '21+',
}

export function priceAndAge(price: string | null | undefined, age: string | null | undefined): string {
  return [price || '', age ? AGES[age] ?? '' : ''].filter(Boolean).join(', ')
}

/** "Sat, Dec 26" in the venue's time zone */
export function shortDay(startsAt: string | Date, timeZone: string): string {
  return new Date(startsAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone })
}

export interface WhenParts {
  date: string
  time: string | null
  timeUnknown: boolean
  end: string | null
  // The end's date, when it falls on a different day from the start
  endDate: string | null
  doors: string | null
}

/** "Friday, April 16, 2027, 8:00 PM to 11:00 PM, doors 7:00 PM" */
export function whenLine(w: WhenParts): string {
  let line = w.date
  if (w.time) line += `, ${w.time}`
  // An end means little without a start
  if (w.end && w.time && !w.timeUnknown) line += w.endDate ? ` to ${w.endDate}, ${w.end}` : ` to ${w.end}`
  if (w.doors) line += `, doors ${w.doors}`
  return line
}

/** "Sat, Dec 26, 8:00 PM", or the day alone when the time is not known */
export function cardWhen(day: string, clock: string | null): string {
  return clock ? `${day}, ${clock}` : day
}

// Venue sites space their text with empty paragraphs and blocks and with
// line breaks between blocks, which on this page open gaps far wider than
// the gap between paragraphs
const BLOCK = '(?:p|div|h[1-6]|ul|ol|li|blockquote|figure|section|article|table|hr)'
const BR = '<br\\s*\\/?>'
const EMPTY_BLOCK = new RegExp(`<(p|div)\\b[^>]*>(?:\\s|&nbsp;|&#160;|${BR})*<\\/\\1>\\s*`, 'gi')
const EMPTY_INLINE = new RegExp(`<(span|strong|em|b|i|u|font)\\b[^>]*>((?:\\s|&nbsp;|&#160;|${BR})*)<\\/\\1>`, 'gi')

export function tidyDescription(html: string): string {
  let out = html
  // Emptying one element can leave its parent empty
  for (let prev = ''; prev !== out;) {
    prev = out
    // An empty wrapper between two words still parts them
    out = out.replace(EMPTY_INLINE, (_, _tag, inside: string) => inside ? ' ' : '').replace(EMPTY_BLOCK, '')
  }
  return out
    .replace(new RegExp(`(${BR}\\s*){2,}`, 'gi'), '<br>')
    .replace(new RegExp(`(${BR}(?:\\s|&nbsp;|&#160;)*)+(?=<\\/${BLOCK}>)`, 'gi'), '')
    .replace(new RegExp(`(<\\/${BLOCK}>\\s*)${BR}\\s*`, 'gi'), '$1')
    .replace(new RegExp(`${BR}\\s*(?=<${BLOCK}\\b)`, 'gi'), '')
}

/** An event lasts this long when its listing gives no end */
export const DEFAULT_EVENT_DURATION_MS = 3 * 60 * 60 * 1000

/** Whether an event has ended: past its end, or three hours after its start without one */
export function eventIsOver(startsAt: string | Date, endsAt: string | Date | null | undefined, now = new Date()): boolean {
  const end = endsAt ? new Date(endsAt) : new Date(new Date(startsAt).getTime() + DEFAULT_EVENT_DURATION_MS)
  return end.getTime() < now.getTime()
}
