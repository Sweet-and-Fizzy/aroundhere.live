/**
 * Cron endpoint for sending favorite artist alerts
 * POST /api/cron/favorite-notifications
 *
 * Authentication: Requires CRON_SECRET token via query param or header
 *
 * Query params (anything else, or a value that cannot be read, is refused):
 *   dryRun: 'true' to count what would be sent, without sending or recording
 *   since: a day (2026-12-20, as the site's own day), not in the future. Not
 *     needed day to day. Shows listed before it are set aside, for every
 *     account that could be alerted today and before anything is sent, and are
 *     never alerted, so a catch-up can be kept short.
 *
 * Emails a person when artists they follow have shows listed in their area
 * that they have not been told about. A show in another area is not sent, and
 * an account with no area gets no alert.
 *
 * What has been sent is kept per account and show (artist_alerts), so a show is
 * alerted once, whenever it became listable and whenever the person followed
 * the artist, and a run that was missed or failed is made up by the next one.
 * Each show is claimed for the account before the email goes and the claim is
 * dropped if the email does not go, so runs that overlap send it once. The
 * send is recorded as soon as the email has gone, before the pause. A claim
 * left with no sent time by a run that was cut short is taken back after an
 * hour and the show is sent by the next run.
 *
 * A show can be alerted twice in two cases only: the email went and recording
 * it failed on both tries, or the run was stopped in the moment between the
 * email going and the record being written. Either way the claim is left with
 * no sent time and is taken back later.
 *
 * The first run covers every upcoming show by followed artists. A run emails
 * at most ALERT_ACCOUNT_LIMIT accounts and leaves the rest for the next.
 *
 * A run where any account failed, or a send could not be recorded, ends with an error, so the cron monitor
 * records it as failed.
 *
 * Has a line in docker/crontab for 9am daily, switched off until the redesign is live.
 */

import type { Prisma } from '@prisma/client'
import { verifyCronAuth } from '../../utils/cron-auth'
import { sendFavoriteNotificationEmail, type SendOutcome } from '../../utils/email'
import { pauseBetweenSends } from '../../utils/email-weekly-blocks'
import { prisma } from '../../utils/prisma'
import { areasOf, FOLLOWED_AREAS_SELECT } from '../../utils/account-area'
import { ALERT_ACCOUNT_LIMIT, ALERT_SHOW_LIMIT, alertRecipientWhere, describeAlertOptions, olderShowsWhere, readAlertOptions, staleClaimsWhere, unsentShowsWhere, waitToRetry } from '../../utils/artist-alerts'

const ACCOUNT_SELECT = {
  id: true,
  email: true,
  ...FOLLOWED_AREAS_SELECT,
  favoriteArtists: {
    select: {
      artistId: true,
      artist: { select: { name: true } },
    },
  },
} as const

const SHOW_SELECT = {
  id: true,
  title: true,
  slug: true,
  startsAt: true,
  startTimeUnknown: true,
  imageUrl: true,
  locationName: true,
  locationCity: true,
  region: { select: { timezone: true } },
  venue: { select: { name: true, city: true } },
  eventArtists: { select: { artistId: true } },
} as const

// Enough of each account to tell what a bounded catch-up sets aside for it
const CANDIDATE_SELECT = {
  id: true,
  ...FOLLOWED_AREAS_SELECT,
  favoriteArtists: { select: { artistId: true } },
} as const

type Candidate = Prisma.UserGetPayload<{ select: typeof CANDIDATE_SELECT }>

const WRITE_CHUNK = 5000

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error'
}

/**
 * Sets aside, for every account that could be alerted, the shows listed before
 * `since` that it has no record for. Done for all accounts at once and before
 * anything is sent, so it does not depend on how far the sending gets.
 * Returns how many shows were (or on a dry run would be) set aside.
 */
async function setAsideOlderShows(accounts: Candidate[], since: Date, now: Date, dryRun: boolean): Promise<number> {
  const following = accounts.flatMap((account) => {
    const areaIds = areasOf(account).map(area => area.id)
    const artistIds = new Set(account.favoriteArtists.map(fa => fa.artistId))
    return areaIds.length > 0 && artistIds.size > 0 ? [{ userId: account.id, areaIds, artistIds }] : []
  })
  if (following.length === 0) return 0

  const older = await prisma.event.findMany({
    where: olderShowsWhere({
      areaIds: [...new Set(following.flatMap(account => account.areaIds))],
      artistIds: [...new Set(following.flatMap(account => [...account.artistIds]))],
      since,
      now,
    }),
    select: {
      id: true,
      regionId: true,
      eventArtists: { select: { artistId: true } },
      artistAlerts: { select: { userId: true } },
    },
  })

  const rows = following.flatMap(account => older
    .filter(show => account.areaIds.includes(show.regionId)
      && show.eventArtists.some(ea => account.artistIds.has(ea.artistId))
      && !show.artistAlerts.some(alert => alert.userId === account.userId))
    .map(show => ({ userId: account.userId, eventId: show.id, skipped: true })))

  if (!dryRun) {
    for (let from = 0; from < rows.length; from += WRITE_CHUNK) {
      await prisma.artistAlert.createMany({ data: rows.slice(from, from + WRITE_CHUNK), skipDuplicates: true })
    }
  }
  return rows.length
}

export default defineEventHandler(async (event) => {
  // Verify cron authentication
  verifyCronAuth(event)

  // Read from the address as sent, so nothing is dropped before it is checked
  const options = readAlertOptions(getRequestURL(event).searchParams, new Date())
  if ('error' in options) {
    throw createError({ statusCode: 400, message: options.error })
  }
  const { dryRun, since } = options

  const start = Date.now()
  const results = {
    // Claims a run that was cut short left behind, taken back by this one
    claimsReleased: 0,
    // Past the limit for one run; they are untouched and go in the next run
    accountsHeldOver: 0,
    usersProcessed: 0,
    emailsSent: 0,
    emailsFailed: 0,
    // The email went but could not be recorded as sent
    emailsUnrecorded: 0,
    // Held back by the dev server: not sent, not recorded, not a failure
    emailsWithheld: 0,
    usersSkipped: 0,
    showsSent: 0,
    // Past the limit for one email; they go in the next run
    showsHeldOver: 0,
    // Listed before ?since=, set aside without an alert
    showsSkipped: 0,
    errors: [] as string[],
  }

  let accounts: Candidate[]
  try {
    if (!dryRun) {
      results.claimsReleased = (await prisma.artistAlert.deleteMany({ where: staleClaimsWhere(new Date()) })).count
    }
    accounts = await prisma.user.findMany({
      where: alertRecipientWhere(),
      select: CANDIDATE_SELECT,
      // Always the same order, so the accounts left for the next run are the same ones
      orderBy: { id: 'asc' },
    })
    // The first catch-up can be bounded: older shows are set aside for good
    if (since) {
      results.showsSkipped = await setAsideOlderShows(accounts, since, new Date(), dryRun)
    }
  } catch (error) {
    console.error('[Artist Alerts] Could not read accounts:', message(error))
    throw createError({ statusCode: 500, message: `Artist alerts did not run: ${message(error)}` })
  }

  console.log(`[Artist Alerts] Processing ${accounts.length} accounts`)

  for (const [index, { id }] of accounts.entries()) {
    if (results.emailsSent + results.emailsFailed + results.emailsUnrecorded + results.emailsWithheld >= ALERT_ACCOUNT_LIMIT) {
      results.accountsHeldOver = accounts.length - index
      console.log(`[Artist Alerts] Reached ${ALERT_ACCOUNT_LIMIT} accounts in one run: ${results.accountsHeldOver} accounts left for the next run`)
      break
    }
    results.usersProcessed++

    try {
      // The run takes a while, so the account is read again, by the same
      // rule, just before deciding what to send it
      const user = await prisma.user.findFirst({
        where: { AND: [alertRecipientWhere(), { id }] },
        select: ACCOUNT_SELECT,
      })

      // No area, no alert: there is no area whose shows this account asked for
      const areas = areasOf(user)
      const areaIds = areas.map(area => area.id)
      const artistIds = user ? user.favoriteArtists.map(fa => fa.artistId) : []
      if (!user || areaIds.length === 0 || artistIds.length === 0) {
        results.usersSkipped++
        continue
      }

      const now = new Date()
      const unsent = unsentShowsWhere({ userId: user.id, areaIds, artistIds, now })

      const waiting = await prisma.event.findMany({
        // Older shows were set aside before the loop; a dry run wrote nothing, so it leaves them out here
        where: since ? { AND: [unsent, { createdAt: { gte: since } }] } : unsent,
        select: SHOW_SELECT,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      })

      if (waiting.length === 0) {
        results.usersSkipped++
        continue
      }

      // One email lists the soonest shows; the rest wait for the next run
      const batch = waiting.slice(0, ALERT_SHOW_LIMIT)
      const heldOver = waiting.length - batch.length

      if (dryRun) {
        console.log(`[Dry Run] Would send account ${user.id} ${batch.length} shows, ${heldOver} held over`)
        results.emailsSent++
        results.showsSent += batch.length
        results.showsHeldOver += heldOver
        continue
      }

      // Claim each show for this account before the email goes. A show another
      // run has already claimed is left to that run.
      const claim = (shows: Array<{ id: string }>) => prisma.artistAlert.createManyAndReturn({
        data: shows.map(show => ({ userId: user.id, eventId: show.id })),
        skipDuplicates: true,
        select: { id: true, eventId: true },
      })
      let claimed: Awaited<ReturnType<typeof claim>>
      try {
        claimed = await claim(batch)
      } catch (error) {
        // A show deleted since it was read fails the claim for all of them:
        // claim the ones that are still there. Any other error is this
        // account's failure; if the claim was in fact written, it is left
        // with no sent time and taken back by a later run.
        if ((error as { code?: string }).code !== 'P2003') throw error
        const still = await prisma.event.findMany({ where: { id: { in: batch.map(show => show.id) } }, select: { id: true } })
        claimed = await claim(still)
      }
      if (claimed.length === 0) {
        results.usersSkipped++
        continue
      }
      const claimIds = claimed.map(claim => claim.id)
      const claimedShows = new Set(claimed.map(claim => claim.eventId))
      const artistNames = new Map(user.favoriteArtists.map(fa => [fa.artistId, fa.artist.name]))

      let outcome: SendOutcome | undefined
      try {
        outcome = await sendFavoriteNotificationEmail(user.email, {
          userId: user.id,
          moreCount: heldOver,
          severalAreas: areaIds.length > 1,
          areaSlug: areas[0]?.slug,
          events: batch.filter(show => claimedShows.has(show.id)).map(show => ({
            id: show.id,
            title: show.title,
            slug: show.slug,
            startsAt: show.startsAt,
            startTimeUnknown: show.startTimeUnknown,
            imageUrl: show.imageUrl,
            timezone: show.region.timezone,
            venue: {
              name: show.venue?.name || show.locationName || 'TBA',
              city: show.venue?.city || show.locationCity || null,
            },
            matchedArtists: show.eventArtists
              .map(ea => artistNames.get(ea.artistId))
              .filter((name): name is string => !!name),
          })),
        })
      } finally {
        // Not sent after all: give the shows back so the next run sends them
        if (!outcome?.success) {
          await prisma.artistAlert.deleteMany({ where: { id: { in: claimIds } } })
        }
      }
      // The email has gone: record it at once, before the pause. If that
      // fails it is tried once more after a short wait.
      let recordError: unknown = null
      if (outcome.success) {
        const sentAt = new Date()
        const record = async () => {
          await prisma.artistAlert.updateMany({ where: { id: { in: claimIds } }, data: { sentAt } })
          await prisma.user.update({ where: { id: user.id }, data: { lastNotificationSent: sentAt } })
        }
        try {
          await record()
        } catch {
          await waitToRetry()
          await record().catch((error) => { recordError = error ?? new Error('Unknown error') })
        }
      }

      if (!outcome.success) {
        if (outcome.withheld) {
          results.emailsWithheld++
        } else {
          results.emailsFailed++
          results.errors.push(`Failed to send to account ${user.id}`)
        }
      } else if (recordError) {
        results.emailsUnrecorded++
        results.errors.push(`Sent to account ${user.id} but could not record it: ${message(recordError)}`)
      } else {
        results.emailsSent++
        results.showsSent += claimed.length
        results.showsHeldOver += heldOver
      }
      await pauseBetweenSends()
    } catch (error) {
      results.emailsFailed++
      results.errors.push(`Error processing account ${id}: ${message(error)}`)
    }
  }

  console.log(`[Artist Alerts] Completed: ${results.emailsSent} sent, ${results.emailsFailed} failed, ${results.emailsUnrecorded} sent but not recorded, ${results.emailsWithheld} withheld, ${results.usersSkipped} skipped`)

  // Each account's failure is kept to that account; the run as a whole still
  // fails so server/plugins/cron-monitor.ts records and alerts
  if (results.emailsFailed > 0 || results.emailsUnrecorded > 0) {
    console.error(`[Artist Alerts] ${results.errors.join('; ')}`)
    const inForce = Object.entries(describeAlertOptions(options)).map(([name, value]) => `${name}=${value ?? 'none'}`).join(', ')
    throw createError({
      statusCode: 500,
      message: `Artist alerts (${inForce}): ${results.emailsFailed} failed, ${results.emailsUnrecorded} sent but not recorded, ${results.emailsSent} sent. ${results.errors.join('; ')}`,
    })
  }

  return {
    success: true,
    dryRun,
    options: describeAlertOptions(options),
    duration: Date.now() - start,
    results,
  }
})
