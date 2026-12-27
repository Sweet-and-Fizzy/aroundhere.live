import { createHash, randomBytes } from 'node:crypto'
import type { Buffer } from 'node:buffer'
import type { Prisma, PrismaClient } from '@prisma/client'
import { feedListingConditions } from './event-query'
import { PUBLIC_ONLY } from './region-visibility'
import { buildCalendar, DEFAULT_CALENDAR_TIMEZONE, type IcalEvent } from './ical'

/**
 * The calendar feeds people subscribe to: one per venue, and one per account
 * at an address holding a long random key. A feed is read by calendar programs
 * that are not signed in, so both carry only what the site's lists show a
 * signed-out visitor, whoever the account is.
 */

export const FEED_EVENT_LIMIT = 500
export const PERSONAL_FEED_NAME = 'My AroundHere.live events'

// An event stays in a feed until it has most likely ended, so tonight's show
// does not vanish from a calendar while it is on
const RECENT_MS = 3 * 60 * 60 * 1000

const FEED_KEY = /^[A-Za-z0-9_-]{32}$/

/** 24 random bytes (192 bits) as 32 characters that are safe in an address. */
export function newFeedKey(random: (size: number) => Buffer = randomBytes): string {
  return random(24).toString('base64url')
}

export function isFeedKey(value: unknown): value is string {
  return typeof value === 'string' && FEED_KEY.test(value)
}

export const icalEventSelect = {
  id: true,
  slug: true,
  title: true,
  startsAt: true,
  endsAt: true,
  startTimeUnknown: true,
  isCancelled: true,
  updatedAt: true,
  summary: true,
  description: true,
  locationName: true,
  locationAddress: true,
  locationCity: true,
  locationState: true,
  region: { select: { timezone: true } },
  venue: { select: { name: true, address: true, city: true, state: true, postalCode: true } },
} satisfies Prisma.EventSelect

type IcalEventRow = Prisma.EventGetPayload<{ select: typeof icalEventSelect }>

export function toIcalEvent(row: IcalEventRow): IcalEvent {
  const { region, ...event } = row
  return { ...event, timezone: region.timezone }
}

export interface FeedOptions {
  siteUrl: string
  now: Date
}

export interface CalendarFile {
  ics: string
  filename: string
}

// Cancelled events are kept: a calendar that already holds one needs to be
// told it is off
function upcoming(prisma: PrismaClient, which: Prisma.EventWhereInput, now: Date) {
  return prisma.event.findMany({
    where: {
      AND: [
        ...feedListingConditions(),
        which,
        { startsAt: { gte: new Date(now.getTime() - RECENT_MS) } },
      ],
    },
    select: icalEventSelect,
    // The id settles ties, so the same data always gives the same feed
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    take: FEED_EVENT_LIMIT,
  })
}

/** Whether a venue has a feed: the same rule the feed itself looks the venue up by. */
export function venueHasFeed(venue: { isActive: boolean, region: { isPublic: boolean } }): boolean {
  return venue.isActive && venue.region.isPublic
}

/** A venue's feed, or null when there is no such venue for a signed-out visitor. */
export async function venueFeed(prisma: PrismaClient, slug: unknown, options: FeedOptions): Promise<CalendarFile | null> {
  if (typeof slug !== 'string' || !slug) return null

  const venue = await prisma.venue.findFirst({
    where: { slug, isActive: true, ...PUBLIC_ONLY.venue },
    select: { id: true, name: true, slug: true, region: { select: { timezone: true } } },
  })
  if (!venue) return null

  const events = await upcoming(prisma, { venueId: venue.id }, options.now)
  return {
    ics: buildCalendar({ ...options, name: venue.name, timezone: venue.region.timezone, events: events.map(toIcalEvent) }),
    filename: `${venue.slug}.ics`,
  }
}

/**
 * The feed of the account holding this key, or null when no active account
 * does. Built from what the account has saved right now: events at its
 * favourite venues, by artists it follows, and ones it marked interested or
 * going. One query, so an event that matches more than once appears once.
 */
export async function personalFeed(prisma: PrismaClient, key: unknown, options: FeedOptions): Promise<CalendarFile | null> {
  if (!isFeedKey(key)) return null

  const user = await prisma.user.findFirst({
    where: { calendarFeedKey: key, isActive: true },
    select: { id: true, region: { select: { timezone: true } } },
  })
  if (!user) return null

  const userId = user.id
  const events = await upcoming(prisma, {
    OR: [
      { venue: { favoritedBy: { some: { userId } } } },
      { eventArtists: { some: { artist: { favoritedBy: { some: { userId } } } } } },
      { userAttendance: { some: { userId, status: { in: ['INTERESTED', 'GOING'] } } } },
    ],
  }, options.now)

  return {
    ics: buildCalendar({
      ...options,
      name: PERSONAL_FEED_NAME,
      timezone: user.region?.timezone ?? DEFAULT_CALENDAR_TIMEZONE,
      events: events.map(toIcalEvent),
    }),
    filename: 'aroundhere-my-events.ics',
  }
}

/** The account's key, made the first time it is asked for. Null for a missing or inactive account. */
export async function feedKeyFor(prisma: PrismaClient, userId: string): Promise<string | null> {
  const read = () => prisma.user.findUnique({ where: { id: userId }, select: { calendarFeedKey: true, isActive: true } })

  const user = await read()
  if (!user?.isActive) return null
  if (user.calendarFeedKey) return user.calendarFeedKey

  // Only fills an empty key, so two first requests at once end up with the same one
  await prisma.user.updateMany({ where: { id: userId, calendarFeedKey: null }, data: { calendarFeedKey: newFeedKey() } })
  return (await read())?.calendarFeedKey ?? null
}

/** Give the account a new key; the address with the old one stops working. */
export async function replaceFeedKey(prisma: PrismaClient, userId: string): Promise<string | null> {
  const key = newFeedKey()
  const { count } = await prisma.user.updateMany({ where: { id: userId, isActive: true }, data: { calendarFeedKey: key } })
  return count === 1 ? key : null
}

export function personalFeedPath(key: string): string {
  return `/feeds/${key}/calendar.ics`
}

/**
 * A tag that changes only when the calendar does. The time the feed was built
 * is left out, or it would be new on every request.
 */
export function calendarEtag(ics: string): string {
  return `"${createHash('sha256').update(ics.replace(/^DTSTAMP:.*\r\n/gm, '')).digest('base64url')}"`
}

/** Whether an If-None-Match header names this tag. */
export function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false
  return header.split(',').map(tag => tag.trim().replace(/^W\//, '')).some(tag => tag === etag || tag === '*')
}

/**
 * Response headers for a feed. A venue feed is the same for everyone and may
 * be stored briefly; a personal one is never stored. Neither belongs in search
 * results.
 */
export function calendarHeaders(filename: string, audience: 'public' | 'private'): Record<string, string> {
  return {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': `inline; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '')}"`,
    'Cache-Control': audience === 'public' ? 'public, max-age=900' : 'private, no-store',
    'X-Robots-Tag': 'noindex',
  }
}
