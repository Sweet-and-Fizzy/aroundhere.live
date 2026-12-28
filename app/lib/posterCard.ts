/**
 * The poster card's small rules: how big the title is set when there is no
 * poster, what the big date above a day says, and the one-line place.
 */

export type TypesetSize = 'l' | 'm' | 's'

/** A word's width in ordinary letters; one all in capitals is a little wider. */
const wordWidth = (word: string) => /\p{L}/u.test(word) && word === word.toUpperCase() ? word.length * 1.1 : word.length

/**
 * With no poster the title fills the card. A short title of short words is set
 * large; longer titles, or one long word that would not fit the width, step down.
 */
export function typesetSize(title: string): TypesetSize {
  const longestWord = Math.max(...title.split(/\s+/).map(wordWidth))
  if (title.length <= 16 && longestWord <= 9) return 'l'
  if (title.length <= 38 && longestWord <= 13) return 'm'
  return 's'
}

/**
 * The day an event is listed under, as YYYY-MM-DD: the day at the venue, so a
 * visitor (or a server) in another time zone sees it under the same date.
 */
export function dayKey(startsAt: string, timezone: string): string {
  return new Date(startsAt).toLocaleDateString('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
}

export interface DayStamp {
  day: string
  weekday: string
  month: string
  /** The whole date in words, for screen readers */
  full: string
}

const DAY = 24 * 60 * 60 * 1000

/**
 * The year is added only when the date is most of a year away, where the month
 * alone could be taken for this year's.
 */
export function dayStamp(date: Date, today: Date = new Date()): DayStamp {
  const farOff = date.getTime() - today.getTime() > 300 * DAY
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-US', options)
  const month = part({ month: 'long' })
  const year = String(date.getFullYear())
  const full = part({ weekday: 'long', month: 'long', day: 'numeric' })
  return {
    day: part({ day: 'numeric' }),
    weekday: part({ weekday: 'long' }),
    month: farOff ? `${month} ${year}` : month,
    full: farOff ? `${full}, ${year}` : full,
  }
}

interface Placed {
  venue?: { name: string, city?: string | null } | null
  locationName?: string | null
  locationCity?: string | null
}

export function placeLine(event: Placed): string | null {
  const name = event.venue?.name ?? event.locationName
  if (!name) return null
  const town = event.venue ? event.venue.city : event.locationCity
  return town ? `${name}, ${town}` : name
}
