/**
 * Cron endpoint for sending weekly AI-curated recommendations
 * POST /api/cron/weekly-recommendations
 *
 * Authentication: Requires CRON_SECRET token via query param or header
 *
 * Query params:
 *   dryRun: 'true' to preview without sending emails
 *   limit: max users to process (default: everyone due)
 *   userId: test send to one account (skips the cooldown, the confirmed-address
 *     rule and the ask-once rule; still needs the account active and subscribed)
 *
 * Sends personalized recommendations in three sections:
 *   1. Favorite artists this week (deterministic)
 *   2. Weekend picks (Fri-Sun, AI-curated)
 *   3. Coming up (Mon+2wks, AI-curated)
 *
 * Every section but the person's own saved events comes from the account's
 * area. An account with no area is sent none of them: it gets one small email
 * asking it to choose an area, and is then left out until it has one.
 *
 * Recommended crontab:
 *   Wednesday 8am: 0 8 * * 3 curl -sX POST "http://localhost:3000/api/cron/weekly-recommendations?token=$CRON_SECRET"
 *
 * Testing:
 *   To send a test email to a specific user (bypasses the 6-day cooldown):
 *   curl -X POST "http://localhost:3000/api/cron/weekly-recommendations?userId=USER_ID" -H "Authorization: Bearer $CRON_SECRET"
 *
 *   Find user IDs via the database or check server logs for previous sends.
 */

import type { EventType, Prisma } from '@prisma/client'
import { addDays } from 'date-fns'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import { weeklyListingDays } from '../../../shared/utils/weeklyListing'
import { verifyCronAuth } from '../../utils/cron-auth'
import { sendAreaPromptEmail, sendRecommendationEmail } from '../../utils/email'
import { describeRun, pauseBetweenSends, weeklyRecipientWhere } from '../../utils/email-weekly-blocks'
import { prisma } from '../../utils/prisma'
import { otherKindsLine, splitByKind } from '../../utils/weekly-kinds'
import { PUBLIC_ONLY } from '../../utils/region-visibility'
import {
  getUserProfile,
  findCandidateEvents,
  scoreEventsForUser,
  rankRecommendations,
  findFavoriteArtistEvents,
} from '../../services/recommendations'
import { actKeys, repeatKey } from '../../services/recommendations/repeats'
import { curateEvents, curateMultipleSections, type CuratedEvent } from '../../services/recommendations/ai-curator'
import { listableEventWhere } from '../../services/recommendations/listing-region'
import { areasOf, FOLLOWED_AREAS_SELECT } from '../../utils/account-area'

interface WeekendListingEvent {
  time: string
  venue: string
  title: string
  slug: string
  kind?: string
  attendanceStatus?: 'INTERESTED' | 'GOING'
}

interface WeekendDayListings {
  date: Date
  dayLabel: string
  events: WeekendListingEvent[]
}

interface UpcomingAttendanceEvent {
  id: string
  title: string
  slug: string
  startsAt: Date
  startTimeUnknown?: boolean
  imageUrl: string | null
  locationName?: string | null
  locationCity?: string | null
  venue: {
    name: string
    city: string | null
  } | null
  status: 'INTERESTED' | 'GOING'
}

/** Another area an account follows: its picks, and the site's page for its week when something is on. */
interface OtherAreaPicks { name: string; path: string | null; picks: CuratedEvent[] }

export default defineEventHandler(async (event) => {
  // Verify cron authentication
  verifyCronAuth(event)

  const query = getQuery(event)
  const dryRun = query.dryRun === 'true'
  // No cap unless asked for: whoever a cap cut off would get no email that week
  const limit = Number(query.limit) > 0 ? Math.floor(Number(query.limit)) : undefined
  const targetUserId = query.userId as string | undefined

  const start = Date.now()
  const results = {
    usersProcessed: 0,
    emailsSent: 0,
    emailsFailed: 0,
    // Held back by the dev server: not sent, not recorded, not a failure
    emailsWithheld: 0,
    usersSkipped: 0,
    recommendationsLogged: 0,
    tokensUsed: 0,
    errors: [] as string[],
  }

  try {
    // Calculate date ranges
    const now = new Date()
    const todayStart = new Date(now)
    todayStart.setHours(0, 0, 0, 0)

    // Section 1: Favorite artists - next 7 days
    const favoriteArtistsEnd = new Date(todayStart)
    favoriteArtistsEnd.setDate(favoriteArtistsEnd.getDate() + 7)

    // Section 2: Weekend picks - next Fri, Sat, Sun
    const { weekendStart, weekendEnd } = getNextWeekend(now)

    // Section 3: Coming up - Monday after weekend through 2 weeks out
    const comingUpStart = new Date(weekendEnd.getTime() + 1) // the moment the weekend ends
    const comingUpEnd = new Date(todayStart)
    comingUpEnd.setDate(comingUpEnd.getDate() + 14)

    console.log(`[Weekly Recommendations] Date ranges:`)
    console.log(`  Favorite artists: ${todayStart.toDateString()} - ${favoriteArtistsEnd.toDateString()}`)
    console.log(`  Weekend picks: ${weekendStart.toDateString()} - ${weekendEnd.toDateString()}`)
    console.log(`  Coming up: ${comingUpStart.toDateString()} - ${comingUpEnd.toDateString()}`)

    // Get users who want recommendations
    // A run for one named account is a test send: it skips the weekly
    // cooldown, the confirmed-address rule and the ask-once rule, but never
    // writes to an account that unsubscribed or was closed
    const userWhere = targetUserId
      ? { enableRecommendations: true, isActive: true, id: targetUserId }
      : weeklyRecipientWhere(now)

    const userSelect = {
      id: true,
      email: true,
      interestDescription: true,
      enableRecommendations: true,
      isActive: true,
      lastRecommendationSent: true,
      areaPromptSentAt: true,
      regionId: true,
      ...FOLLOWED_AREAS_SELECT,
    } as const

    const users = await prisma.user.findMany({
      where: userWhere,
      select: userSelect,
      take: limit,
    })

    console.log(`[Weekly Recommendations] Processing ${users.length} users`)

    for (const listed of users) {
      results.usersProcessed++

      try {
        // The run takes minutes, so the account is read again just before
        // deciding what, if anything, to send it
        const user = await prisma.user.findUnique({ where: { id: listed.id }, select: userSelect })
        // Another run may have written to it meanwhile
        const sentMeanwhile = user?.lastRecommendationSent?.getTime() !== listed.lastRecommendationSent?.getTime()
        if (!user || !user.enableRecommendations || !user.isActive || sentMeanwhile) {
          results.usersSkipped++
          continue
        }

        // The account's own area, whose week is listed in full, and any others
        // it follows. With none, nothing below guesses one.
        const areas = areasOf(user)
        const areaIds = areas.map(followed => followed.id)
        const [area, ...others] = areas

        // No area: no listings or picks from anywhere. The account is asked
        // once to choose one, and not again until it has.
        if (!area) {
          if (user.areaPromptSentAt && !targetUserId) {
            console.log(`[Weekly Recommendations] User ${user.email}: skipped, no area and already asked to choose one`)
            results.usersSkipped++
            continue
          }
          if (dryRun) {
            console.log(`[Dry Run] Would ask ${user.email} to choose an area`)
            results.emailsSent++
            continue
          }
          const { events: upcomingAttendanceEvents } = await upcomingAttendance(user.id, todayStart)
          // Mark the account as asked before sending, and send only if this
          // run was the one to mark it, so overlapping runs cannot both send.
          // An area saved since the account was read leaves nothing to mark.
          const claimedAt = new Date()
          const claim = await prisma.user.updateMany({
            where: { id: user.id, regionId: user.regionId, ...(targetUserId ? {} : { areaPromptSentAt: null }) },
            data: { areaPromptSentAt: claimedAt },
          })
          if (claim.count === 0) {
            results.usersSkipped++
            continue
          }
          let sent = false
          let withheld = false
          try {
            const outcome = await sendAreaPromptEmail(user.email, { userId: user.id, upcomingAttendanceEvents })
            sent = outcome.success
            withheld = !outcome.success && !!outcome.withheld
          } finally {
            // Not sent after all: put things back so the next run tries again
            if (!sent) {
              await prisma.user.updateMany({
                where: { id: user.id, areaPromptSentAt: claimedAt },
                data: { areaPromptSentAt: user.areaPromptSentAt },
              })
            }
          }
          await pauseBetweenSends()
          if (sent) {
            results.emailsSent++
          } else if (withheld) {
            results.emailsWithheld++
          } else {
            results.emailsFailed++
            results.errors.push(`Failed to send to ${user.email}`)
          }
          continue
        }

        // Get user's full profile for scoring
        const userProfile = await getUserProfile(user.id)
        if (!userProfile) {
          console.log(`[Weekly Recommendations] User ${user.email}: No profile, skipping`)
          results.usersSkipped++
          continue
        }

        // Section 1: Favorite artist events (deterministic), in the areas the account follows
        // Use 'now' to exclude events that have already started
        const favoriteArtistEvents = await findFavoriteArtistEvents(user.id, now, favoriteArtistsEnd, areaIds)

        // Track event IDs for deduplication across sections
        // Include attended events (interested/going) so we don't recommend what they already know about
        const usedEventIds = new Set([
          ...favoriteArtistEvents.map((e) => e.event.id),
          ...userProfile.attendingEventIds,
        ])

        // Section 2 & 3: Get and score candidate events
        let weekendPicks: CuratedEvent[] = []
        let comingUpPicks: CuratedEvent[] = []
        let rankedCount = 0

        // Only do AI curation if user has a taste profile
        if (userProfile.tasteProfileEmbedding) {
          // Weekend candidates - filter by region for discovery, exclude favorite artist events and attended events
          // Use max of weekendStart and now to exclude past events
          const weekendQueryStart = weekendStart > now ? weekendStart : now
          const weekendCandidates = await findCandidateEvents(
            weekendQueryStart,
            weekendEnd,
            Array.from(usedEventIds),
            50,
            [area.id],
            userProfile.favoriteEventTypes
          )

          const scoredWeekend = await scoreEventsForUser(weekendCandidates, userProfile)
          // Use default threshold (0.15) - AI curation will further filter weak matches
          const rankedWeekend = rankRecommendations(scoredWeekend)

          // Add weekend picks to used set before getting coming up
          const weekendEventIds = rankedWeekend.map((e) => e.event.id)

          // Coming up candidates - filter by region, exclude favorite artist + weekend
          const comingUpExclude = [...Array.from(usedEventIds), ...weekendEventIds]
          const comingUpCandidates = await findCandidateEvents(
            comingUpStart,
            comingUpEnd,
            comingUpExclude,
            50,
            [area.id],
            userProfile.favoriteEventTypes
          )

          // Nor another date of something already in the weekend list
          const weekendRepeats = new Set(rankedWeekend.map(e => repeatKey(e.event)))
          const scoredComingUp = await scoreEventsForUser(comingUpCandidates.filter(e => !weekendRepeats.has(repeatKey(e))), userProfile)
          const rankedComingUp = rankRecommendations(scoredComingUp)
          rankedCount = rankedWeekend.length + rankedComingUp.length

          // AI curate both sections
          if (rankedWeekend.length > 0 || rankedComingUp.length > 0) {
            const curationResult = await curateMultipleSections(
              rankedWeekend,
              rankedComingUp,
              userProfile,
              6
            )

            weekendPicks = curationResult.weekend
            comingUpPicks = curationResult.comingUp
            results.tokensUsed += curationResult.tokensUsed

            // Add weekend picks to used set
            for (const pick of weekendPicks) {
              usedEventIds.add(pick.event.id)
            }
          }
        }

        // The person's own saved events, and a lookup of their status by event
        const { events: upcomingAttendanceEvents, statusByEvent: attendanceMap, acts: savedActs } = await upcomingAttendance(user.id, todayStart)

        // Section 4: Full week listings for the account's area
        // The next 7 days, of the kinds the person wants
        // Use 'now' to exclude events that have already started, and run to the
        // end of the last day where the area is, whatever the server's clock
        const lastDay = formatInTimeZone(addDays(now, 7), area.timezone, 'yyyy-MM-dd')
        const weekListingEnd = fromZonedTime(`${lastDay}T23:59:59.999`, area.timezone)
        const allWeekendEvents = await prisma.event.findMany({
          where: {
            ...listableEventWhere,
            regionId: area.id,
            startsAt: {
              gte: now,
              lte: weekListingEnd,
            },
          },
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            startTimeUnknown: true,
            locationName: true,
            eventType: true,
            isMusic: true,
            venue: {
              select: {
                name: true,
              },
            },
          },
          orderBy: {
            startsAt: 'asc',
          },
        })

        const { listed: wantedEvents, others: kindsLeftOut } = splitByKind(allWeekendEvents, userProfile.favoriteEventTypes)
        const otherKinds = otherKindsLine(kindsLeftOut, {
          areaSlug: area.slug,
          from: formatInTimeZone(now, area.timezone, 'yyyy-MM-dd'),
          to: lastDay,
        })

        // The same week in each of the other areas, where something the person
        // wants is on. The site leaves out events nobody has classified yet.
        const chosen = userProfile.favoriteEventTypes as EventType[]
        const wanted: Prisma.EventWhereInput[] = [
          { isMusic: { not: null } },
          ...(chosen.length > 0 ? [{ OR: [{ isMusic: true }, { eventType: { in: chosen } }] }] : []),
        ]
        // and a few picks from each, kept apart so that a busy area cannot take
        // the places of what is nearby. Many areas share about a dozen places.
        const otherAreas: OtherAreaPicks[] = []
        const placesEach = Math.max(1, Math.min(3, Math.floor(12 / others.length)))
        // An act in the email already, or saved for these weeks, is not picked again elsewhere
        const shownActs = new Set([
          ...savedActs.filter(act => act.startsAt <= comingUpEnd).flatMap(act => act.keys),
          ...favoriteArtistEvents.flatMap(fav => fav.matchedArtistIds),
          ...[...favoriteArtistEvents, ...weekendPicks, ...comingUpPicks].flatMap(pick => actKeys(pick.event)),
        ])
        for (const other of others) {
          let picks: CuratedEvent[] = []
          if (userProfile.tasteProfileEmbedding) {
            const candidates = await findCandidateEvents(
              weekendStart > now ? weekendStart : now,
              comingUpEnd,
              Array.from(usedEventIds),
              50,
              [other.id],
              userProfile.favoriteEventTypes
            )
            const scored = await scoreEventsForUser(candidates.filter(e => !actKeys(e).some(key => shownActs.has(key))), userProfile)
            const ranked = rankRecommendations(scored)
            rankedCount += ranked.length
            if (ranked.length > 0) {
              const curated = await curateEvents(ranked, userProfile, { maxPicks: placesEach, sectionType: 'other_area' })
              picks = curated.picks
              results.tokensUsed += curated.tokensUsed
              for (const key of picks.flatMap(pick => actKeys(pick.event))) shownActs.add(key)
            }
          }
          const from = formatInTimeZone(now, other.timezone, 'yyyy-MM-dd')
          const to = formatInTimeZone(addDays(now, 7), other.timezone, 'yyyy-MM-dd')
          const something = await prisma.event.findFirst({
            where: {
              ...listableEventWhere,
              AND: wanted,
              regionId: other.id,
              startsAt: { gte: now, lte: fromZonedTime(`${to}T23:59:59.999`, other.timezone) },
            },
            select: { id: true },
          })
          if (something || picks.length > 0) {
            otherAreas.push({
              name: other.name,
              path: something ? `/?${new URLSearchParams({ regions: other.slug, dateStart: from, dateEnd: to })}` : null,
              picks,
            })
          }
        }

        // Grouped by day in the area's timezone, with each event's attendance
        const fullWeekendListings: WeekendDayListings[] = weeklyListingDays(wantedEvents, area.timezone).map(day => ({
          ...day,
          events: day.events.map(e => ({ ...e, attendanceStatus: attendanceMap.get(e.id) })),
        }))

        // Check if we have any content to send
        // Attendance alone is not enough - we need recommendations OR listings, here or in another area it follows
        // Attendance is supplemental info shown alongside other content
        const totalRecs = favoriteArtistEvents.length + weekendPicks.length + comingUpPicks.length + otherAreas.reduce((sum, other) => sum + other.picks.length, 0)
        const totalListings = fullWeekendListings.reduce((sum, day) => sum + day.events.length, 0)
        const totalAttendance = upcomingAttendanceEvents.length
        const hasTasteProfile = !!userProfile.tasteProfileEmbedding
        const runSummary = describeRun({ hasTaste: hasTasteProfile, ranked: rankedCount, region: area, listings: totalListings })
        if (totalRecs === 0 && totalListings === 0 && otherAreas.length === 0) {
          console.log(`[Weekly Recommendations] User ${user.email}: skipped, ${runSummary} (${totalAttendance} attendance events)`)
          results.usersSkipped++
          continue
        }

        console.log(
          `[Weekly Recommendations] User ${user.email}: ${favoriteArtistEvents.length} favorites, ${weekendPicks.length} weekend, ${comingUpPicks.length} coming up, ${otherAreas.reduce((sum, other) => sum + other.picks.length, 0)} in other areas, ${totalAttendance} attending, ${runSummary}`
        )

        if (dryRun) {
          console.log(`[Dry Run] Would send email to ${user.email}`)
          results.emailsSent++
        } else {
          // Mark the account as sent to before sending, and send only if this
          // run was the one to mark it, so overlapping runs cannot both send.
          // A real weekly email also ends any earlier request to choose an
          // area, so an account that loses its area again is asked once more.
          const claimedAt = new Date()
          const claim = await prisma.user.updateMany({
            where: { id: user.id, lastRecommendationSent: user.lastRecommendationSent },
            data: { lastRecommendationSent: claimedAt, areaPromptSentAt: null },
          })
          if (claim.count === 0) {
            results.usersSkipped++
            continue
          }
          let sent = false
          let withheld = false
          try {
            const outcome = await sendRecommendationEmail(user.email, {
              userId: user.id,
              favoriteArtistEvents,
              weekendPicks,
              comingUpPicks,
              upcomingAttendanceEvents,
              fullWeekendListings,
              chosenKinds: userProfile.favoriteEventTypes,
              otherKinds,
              isFirstEmail: !user.lastRecommendationSent,
              areaName: area.name,
              areaSlug: area.slug,
              alsoCovers: others.map(other => other.name),
              otherAreas,
              hasTasteProfile,
            })
            sent = outcome.success
            withheld = !outcome.success && !!outcome.withheld
          } finally {
            // Not sent after all: put things back so the next run tries again
            if (!sent) {
              await prisma.user.updateMany({
                where: { id: user.id, lastRecommendationSent: claimedAt },
                data: { lastRecommendationSent: user.lastRecommendationSent, areaPromptSentAt: user.areaPromptSentAt },
              })
            }
          }
          await pauseBetweenSends()

          if (sent) {
            results.emailsSent++

            // Log recommendations
            const logsToCreate: Array<{
              userId: string
              eventId: string
              recommendationType: string
              confidenceScore: number
              matchReason: string
            }> = []

            for (const fav of favoriteArtistEvents) {
              logsToCreate.push({
                userId: user.id,
                eventId: fav.event.id,
                recommendationType: 'FAVORITE_ARTIST',
                confidenceScore: 1.0,
                matchReason: `Featuring: ${fav.matchedArtists.join(', ')}`,
              })
            }

            for (const pick of weekendPicks) {
              logsToCreate.push({
                userId: user.id,
                eventId: pick.event.id,
                recommendationType: 'AI_WEEKEND_PICK',
                confidenceScore: pick.score,
                matchReason: pick.explanation,
              })
            }

            for (const pick of comingUpPicks) {
              logsToCreate.push({
                userId: user.id,
                eventId: pick.event.id,
                recommendationType: 'AI_COMING_UP',
                confidenceScore: pick.score,
                matchReason: pick.explanation,
              })
            }

            for (const pick of otherAreas.flatMap(other => other.picks)) {
              logsToCreate.push({
                userId: user.id,
                eventId: pick.event.id,
                recommendationType: 'AI_OTHER_AREA',
                confidenceScore: pick.score,
                matchReason: pick.explanation,
              })
            }

            if (logsToCreate.length > 0) {
              // The email has gone, so a log that fails is not a missed account
              try {
                await prisma.recommendationLog.createMany({ data: logsToCreate })
                results.recommendationsLogged += logsToCreate.length
              } catch (error) {
                console.error(`[Weekly Recommendations] Could not log what was sent to ${user.email}:`, error)
              }
            }
          } else if (withheld) {
            results.emailsWithheld++
          } else {
            results.emailsFailed++
            results.errors.push(`Failed to send to ${user.email}`)
          }
        }
      } catch (error) {
        results.emailsFailed++
        const errorMsg = `Error processing user ${listed.email}: ${error instanceof Error ? error.message : 'Unknown error'}`
        results.errors.push(errorMsg)
        console.error(`[Weekly Recommendations] ${errorMsg}`)
      }
    }

    console.log(
      `[Weekly Recommendations] Completed: ${results.emailsSent} sent, ${results.emailsFailed} failed, ${results.emailsWithheld} withheld, ${results.usersSkipped} skipped, ${results.tokensUsed} tokens`
    )

  } catch (error) {
    console.error('[Weekly Recommendations] Fatal error:', error)
    throw createError({
      statusCode: 500,
      message: `Stopped after ${results.usersProcessed} accounts: ${error instanceof Error ? error.message : 'Unknown error'}`,
    })
  }

  // A failed status, so the cron monitor reports it: people would otherwise go
  // without this week's email and nobody would know. Running the job again
  // reaches only them. The addresses are in the log, not in the alert.
  if (results.emailsFailed > 0) {
    throw createError({
      statusCode: 500,
      message: `${results.emailsFailed} of ${results.usersProcessed} accounts did not get their email. ${results.emailsSent} sent.`,
    })
  }

  return {
    success: true,
    dryRun,
    duration: Date.now() - start,
    results,
  }
})

/**
 * The events a person marked interested or going, from today on, wherever
 * they are: these are the person's own choices, not an area's listings.
 */
async function upcomingAttendance(userId: string, from: Date): Promise<{
  events: UpcomingAttendanceEvent[]
  statusByEvent: Map<string, 'INTERESTED' | 'GOING'>
  acts: Array<{ startsAt: Date; keys: string[] }>
}> {
  const records = await prisma.userEventAttendance.findMany({
    where: {
      userId,
      event: {
        startsAt: { gte: from },
        isCancelled: false,
        ...PUBLIC_ONLY.event,
      },
    },
    select: {
      eventId: true,
      status: true,
      event: {
        select: {
          id: true,
          title: true,
          slug: true,
          startsAt: true,
          startTimeUnknown: true,
          imageUrl: true,
          locationName: true,
          locationCity: true,
          venue: {
            select: {
              name: true,
              city: true,
              region: { select: { timezone: true } },
            },
          },
          eventArtists: { select: { artistId: true } },
        },
      },
    },
    orderBy: {
      event: { startsAt: 'asc' },
    },
  })

  return {
    acts: records.map(({ event }) => ({
      startsAt: event.startsAt,
      keys: actKeys({ title: event.title, artists: event.eventArtists.map(ea => ({ id: ea.artistId })) }),
    })),
    statusByEvent: new Map(records.map(a => [a.eventId, a.status])),
    events: records.map(a => ({
      id: a.event.id,
      title: a.event.title,
      slug: a.event.slug,
      startsAt: a.event.startsAt,
      startTimeUnknown: a.event.startTimeUnknown,
      imageUrl: a.event.imageUrl,
      locationName: a.event.locationName,
      locationCity: a.event.locationCity,
      venue: a.event.venue,
      status: a.status,
    })),
  }
}

/**
 * Get the next weekend (Fri, Sat, Sun) from a given date
 */
function getNextWeekend(from: Date): { weekendStart: Date; weekendEnd: Date } {
  const dayOfWeek = from.getDay() // 0 = Sunday, 5 = Friday, 6 = Saturday

  const weekendStart = new Date(from)
  weekendStart.setHours(0, 0, 0, 0)

  // Find next Friday (or today if it's already Fri-Sun)
  if (dayOfWeek === 0) {
    // Sunday - start from Friday 5 days from now
    weekendStart.setDate(weekendStart.getDate() + 5)
  } else if (dayOfWeek === 6) {
    // Saturday - include today (use yesterday's Friday)
    weekendStart.setDate(weekendStart.getDate() - 1)
  } else if (dayOfWeek === 5) {
    // Friday - start from today
    // weekendStart is already correct
  } else {
    // Mon-Thu - find this coming Friday
    const daysUntilFriday = 5 - dayOfWeek
    weekendStart.setDate(weekendStart.getDate() + daysUntilFriday)
  }

  const weekendEnd = new Date(weekendStart)
  weekendEnd.setDate(weekendEnd.getDate() + 2) // Sunday
  weekendEnd.setHours(23, 59, 59, 999)

  return { weekendStart, weekendEnd }
}
