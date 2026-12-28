import { stripHtmlAndClean } from '../utils/html'
import { AGES } from './eventPage'

// What a scraper found for one event, put into words for the person checking the
// scraper. Nothing here is saved yet, and any field can be missing or wrong.
export interface ScrapedPreview {
  title: string
  when: string
  details: string
  artists: string
  genres: string
  description: string
  ticketUrl: string | null
  imageUrl: string | null
}

const ZONE = 'America/New_York'
const LONGEST = 200

function words(value: unknown): string {
  return typeof value === 'string' ? stripHtmlAndClean(value).trim() : ''
}

function names(value: unknown): string {
  const list = Array.isArray(value) ? value : [value]
  return list.map(item => words(typeof item === 'string' ? item : item?.name)).filter(Boolean).join(', ')
}

// As the scraper gave them, so a wrong value is seen here and not after saving
function priceAndAgeLine(price: unknown, age: unknown): string {
  const priceText = typeof price === 'number' ? `Price: ${price}` : words(price)
  const given = typeof age === 'number' ? String(age) : words(age)
  const ageText = given && (AGES[given] ?? `age not understood: ${given}`)
  const line = [priceText, ageText].filter(Boolean).join(', ')
  return line.charAt(0).toUpperCase() + line.slice(1)
}

function webAddress(value: unknown): string | null {
  return typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null
}

function whenLine(startsAt: unknown, doorsAt: unknown): string {
  if (!startsAt) return 'No date'
  const start = new Date(startsAt as string)
  if (Number.isNaN(start.getTime())) return `Date not understood: ${String(startsAt)}`
  const time = (date: Date) => date.toLocaleTimeString('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' })
  const day = start.toLocaleDateString('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  const doors = doorsAt ? new Date(doorsAt as string) : null
  return `${day}, ${time(start)}${doors && !Number.isNaN(doors.getTime()) ? `, doors ${time(doors)}` : ''}`.replace(/\u202F/g, ' ')
}

export function scrapedPreview(event: Record<string, unknown>): ScrapedPreview {
  const description = words(event.description)
  return {
    title: words(event.title) || 'No title',
    when: whenLine(event.startsAt, event.doorsAt),
    details: priceAndAgeLine(event.coverCharge, event.ageRestriction),
    artists: names(event.artists),
    genres: names(event.genres),
    description: description.length > LONGEST ? `${description.slice(0, LONGEST).trimEnd()}...` : description,
    ticketUrl: webAddress(event.ticketUrl),
    imageUrl: webAddress(event.imageUrl),
  }
}
