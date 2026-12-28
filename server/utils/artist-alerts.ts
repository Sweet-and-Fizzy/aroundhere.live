/**
 * Who gets artist alerts, and which shows an alert is about. Kept out of the
 * cron handler so the rules can be read in one place.
 */
import type { Prisma } from '@prisma/client'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import { CONFIRMED_ADDRESS } from './email-weekly-blocks'
import { eventFilterConditions } from './event-query'

/** The most shows one alert lists. Any beyond it wait for the next alert. */
export const ALERT_SHOW_LIMIT = 20

/**
 * The most accounts one run emails. Well above what a normal day needs; it
 * keeps a surprise (a first run, a large import) to a known size. Accounts
 * beyond it are left for the next run.
 */
export const ALERT_ACCOUNT_LIMIT = 200

/**
 * How long a claim may sit without a sent time before a later run takes the
 * show back. A run takes minutes, so a claim this old was left by a run that
 * was cut short.
 */
export const STALE_CLAIM_MS = 60 * 60 * 1000

/** Claims left behind by a run that was cut short before it could send. */
export function staleClaimsWhere(now: Date): Prisma.ArtistAlertWhereInput {
  return { sentAt: null, skipped: false, claimedAt: { lt: new Date(now.getTime() - STALE_CLAIM_MS) } }
}

/** How long to wait before a second try at recording a send. */
const RECORD_RETRY_MS = 2000

export function waitToRetry(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, RECORD_RETRY_MS))
}

// Days are the site's days, wherever the server's clock is set
const SITE_TIMEZONE = 'America/New_York'
const OPTION_NAMES = ['token', 'dryRun', 'since']

export type AlertOptions = { dryRun: boolean; since: Date | null }

/**
 * The options a run was given, or what is wrong with them. Read from the
 * query string as sent. Anything unknown, repeated, empty or unreadable is
 * refused, so a mistyped option can never turn into a plain run that sends.
 */
export function readAlertOptions(search: URLSearchParams, now: Date): AlertOptions | { error: string } {
  const names = [...search.keys()]
  const unknown = names.find(name => !OPTION_NAMES.includes(name))
  if (unknown !== undefined) return { error: `Unknown option "${unknown}". The options are dryRun and since` }

  const repeated = names.find((name, index) => name !== 'token' && names.indexOf(name) !== index)
  if (repeated) return { error: `${repeated} must be given once` }

  const dryRun = search.get('dryRun')
  if (dryRun !== null && dryRun !== 'true' && dryRun !== 'false') {
    return { error: 'dryRun must be true or false' }
  }

  const given = search.get('since')
  let since: Date | null = null
  if (given !== null) {
    // Only a day written as 2026-12-20 reads back as itself. A day that does
    // not exist (February 31) would otherwise roll into the next month.
    const written = `${given}T00:00:00.000Z`
    const day = new Date(written)
    if (Number.isNaN(day.getTime()) || day.toISOString() !== written) {
      return { error: 'since must be a date, such as 2026-12-20' }
    }
    if (given > formatInTimeZone(now, SITE_TIMEZONE, 'yyyy-MM-dd')) return { error: 'since must not be in the future' }
    // The start of that day where the site is
    since = fromZonedTime(`${given}T00:00:00`, SITE_TIMEZONE)
  }

  return { dryRun: dryRun === 'true', since }
}

/** The options in force, for the result and for error messages. */
export function describeAlertOptions(options: AlertOptions): { dryRun: boolean; since: string | null; accountLimit: number } {
  return { dryRun: options.dryRun, since: options.since?.toISOString() ?? null, accountLimit: ALERT_ACCOUNT_LIMIT }
}

/**
 * Accounts the alerts job may write to: open, with a confirmed address, with
 * artist alerts switched on and notifications not set to "none". The area and
 * the followed artists are checked per account, by the job.
 */
export function alertRecipientWhere(): Prisma.UserWhereInput {
  return {
    notifyFavoriteArtists: true,
    isActive: true,
    notificationFrequency: { not: 'none' },
    AND: [CONFIRMED_ADDRESS],
  }
}

// Upcoming shows the public events list would list (approved, not cancelled,
// classified, not private, in a public area), of every kind and not music
// alone, from sources whose alerts are not paused
function listableShows(now: Date, kept: { regionIds?: string[]; favoriteArtistIds?: string[] }): Prisma.EventWhereInput[] {
  return [
    ...eventFilterConditions({ startDate: now, musicOnly: false, nonMusicOnly: false, ...kept }),
    // A source can have its alerts paused; a show with no source cannot
    { OR: [{ sourceId: null }, { source: { notificationsPaused: false } }] },
  ]
}

/**
 * Shows this account has not been alerted about: upcoming, in an area it follows, with
 * an artist it follows on the bill, and listable as the public events list
 * would list them. `artistIds` must not be empty.
 */
export function unsentShowsWhere(input: {
  userId: string
  areaIds: string[]
  artistIds: string[]
  now: Date
}): Prisma.EventWhereInput {
  return {
    AND: [
      ...listableShows(input.now, { regionIds: input.areaIds, favoriteArtistIds: input.artistIds }),
      // One alert per account and show
      { artistAlerts: { none: { userId: input.userId } } },
    ],
  }
}

/**
 * Listable upcoming shows listed before `since`, in any of these areas, with
 * any of these artists on the bill: what a bounded catch-up sets aside.
 */
export function olderShowsWhere(input: { areaIds: string[]; artistIds: string[]; since: Date; now: Date }): Prisma.EventWhereInput {
  return {
    AND: [
      ...listableShows(input.now, {}),
      { regionId: { in: input.areaIds } },
      { eventArtists: { some: { artistId: { in: input.artistIds } } } },
      { createdAt: { lt: input.since } },
    ],
  }
}
