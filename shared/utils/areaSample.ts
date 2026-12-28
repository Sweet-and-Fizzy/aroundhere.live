import type { ListingSource } from './weeklyListing'

/**
 * The small sample of the weekly email on "Choose your area": a few of the
 * area's events for the coming week, taken from the public events list. That
 * list is approved, not cancelled and public, of every kind but private, which
 * is within what the email itself lists, so the sample never shows something
 * the email would not.
 */
const DEFAULT_TIMEZONE = 'America/New_York'
const SAMPLE_DAYS = 7
const SAMPLE_ROWS = 4
const FIRST_PAGE = 30
// The most the events list gives in one page
const FULL_PAGE = 100
// Below this the number does the area no favours, so it is left out
const SAMPLE_MIN_TOTAL = 5
const PLAIN_HEADING = "This week's would include"

export interface AreaSampleEvent extends ListingSource {
  eventArtists?: unknown[] | null
}

function localDay(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: DEFAULT_TIMEZONE })
}

const startTime = (event: AreaSampleEvent) => new Date(event.startsAt).getTime()

/**
 * The request for the public events list. With no offset it is the first
 * page, which is more than the preview shows: some of today's will already
 * have started, and the rows are chosen from the page rather than taken off
 * the top. With an offset it is the next full page of the same week.
 */
export function areaSampleQuery(areaSlug: string, now: Date, offset?: number): Record<string, string> {
  // Both days are included, so today and the six after it make the seven
  const end = new Date(now.getTime() + (SAMPLE_DAYS - 1) * 24 * 60 * 60 * 1000)
  return {
    regions: areaSlug,
    // Every kind, as the email lists for someone who has not narrowed it
    musicOnly: 'false',
    startDate: localDay(now),
    endDate: localDay(end),
    ...(offset === undefined ? { limit: String(FIRST_PAGE) } : { limit: String(FULL_PAGE), offset: String(offset) }),
  }
}

/** What the email would list: nothing that has already started, each event once. */
export function areaSampleUpcoming<T extends AreaSampleEvent>(events: T[], now: Date): T[] {
  const seen = new Set<string>()
  return events.filter((event) => {
    if (startTime(event) < now.getTime() || seen.has(event.id)) return false
    seen.add(event.id)
    return true
  })
}

/**
 * The few events shown before the list is opened. Events with a linked artist
 * are chosen first, soonest first, since a listing with no artist is often a
 * notice (opening hours and the like); the rest only fill places left over.
 * The chosen few come back in date order, as the email lists them.
 */
export function areaSamplePreview<T extends AreaSampleEvent>(events: T[], now: Date): T[] {
  const hasArtist = (event: AreaSampleEvent) => (event.eventArtists?.length ?? 0) > 0
  return areaSampleUpcoming(events, now)
    .sort((a, b) => Number(hasArtist(b)) - Number(hasArtist(a)) || startTime(a) - startTime(b))
    .slice(0, SAMPLE_ROWS)
    .sort((a, b) => startTime(a) - startTime(b))
}

/**
 * How many events the week still holds. `total` is what the events list
 * counted from the start of today; the ones already started are all on the
 * first page, and are taken off so the number matches the opened list.
 */
export function areaSampleCount(total: number, firstPage: AreaSampleEvent[], now: Date): number {
  const started = firstPage.filter(event => startTime(event) < now.getTime()).length
  return Math.max(0, total - started)
}

/** The words for opening the rest of the week, or null when all of it is showing. */
export function areaSampleExpander(count: number, shown: number): { more: string; showAll: string } | null {
  if (count <= shown) return null
  return { more: `and ${count - shown} more`, showAll: `Show all ${count}` }
}

/**
 * The line above the rows. `count` is the events left in the week, and
 * `areaName` is the area as the site writes it in a sentence
 * ("the Pioneer Valley").
 */
export function areaSampleHeading(count: number, areaName: string | null): string {
  if (!areaName || count < SAMPLE_MIN_TOTAL) return PLAIN_HEADING
  return `This week: ${count} events in ${areaName}, including`
}
