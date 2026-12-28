import { formatInTimeZone } from 'date-fns-tz'
import { EVENT_TYPE_LABELS } from './eventTypeLabels'

/**
 * The listing rows of the Wednesday email: events grouped under a heading per
 * day, each row a time, a title and a venue, with the kind of event if it is
 * not music. The email builds its listings
 * here, and so does the sample on "Choose your area", so the sample shows
 * what the email really lists.
 */
const DEFAULT_TIMEZONE = 'America/New_York'

export interface ListingSource {
  id: string
  title: string
  slug: string
  startsAt: Date | string
  startTimeUnknown?: boolean | null
  locationName?: string | null
  venue?: { name: string } | null
  eventType?: string | null
  isMusic?: boolean | null
}

export interface ListingRow {
  id: string
  time: string
  venue: string
  title: string
  slug: string
  /** Shown beside the title when it is not music */
  kind?: string
}

export interface ListingDay {
  date: Date
  dayLabel: string
  events: ListingRow[]
}

/** An event's start time for emails and messages, in the event's timezone. */
export function eventTimeLabel(
  event: { startsAt: Date | string; startTimeUnknown?: boolean | null },
  timezone = DEFAULT_TIMEZONE,
): string {
  return event.startTimeUnknown ? 'Time TBA' : formatInTimeZone(event.startsAt, timezone, 'h:mm a')
}

function kindLabel(event: ListingSource): string | undefined {
  if (event.isMusic || !event.eventType || event.eventType === 'OTHER' || event.eventType === 'MUSIC') return undefined
  return EVENT_TYPE_LABELS[event.eventType]
}

export function weeklyListingDays(events: ListingSource[], timezone = DEFAULT_TIMEZONE): ListingDay[] {
  const sorted = events
    .map(event => ({ event, startsAt: new Date(event.startsAt) }))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())

  // Events are stored in UTC and grouped by the day it is where they happen
  const days = new Map<string, ListingDay>()
  for (const { event, startsAt } of sorted) {
    const key = formatInTimeZone(startsAt, timezone, 'yyyy-MM-dd')
    let day = days.get(key)
    if (!day) {
      day = {
        date: startsAt,
        dayLabel: startsAt.toLocaleDateString('en-US', { timeZone: timezone, weekday: 'long', month: 'short', day: 'numeric' }),
        events: [],
      }
      days.set(key, day)
    }
    day.events.push({
      id: event.id,
      time: eventTimeLabel(event, timezone),
      venue: event.venue?.name || event.locationName || 'TBA',
      title: event.title,
      slug: event.slug,
      kind: kindLabel(event),
    })
  }
  return [...days.values()]
}
