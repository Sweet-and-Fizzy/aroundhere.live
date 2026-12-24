/**
 * Cron endpoint for sending weekly AI-curated recommendations
 * POST /api/cron/weekly-recommendations
 *
 * Authentication: Requires CRON_SECRET token via query param or header
 *
 * Query params:
 *   dryRun: 'true' to preview without sending emails
 *   limit: max users to process (default: 100)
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

import { weeklyListingDays } from '../../../shared/utils/weeklyListing'
import { verifyCronAuth } from '../../utils/cron-auth'
import { sendAreaPromptEmail, sendRecommendationEmail } from '../../utils/email'
import { describeRun, pauseBetweenSends, weeklyRecipientWhere } from '../../utils/email-weekly-blocks'
import { prisma } from '../../utils/prisma'
import { PUBLIC_ONLY } from '../../utils/region-visibility'
import {
  getUserProfile,
  findCandidateEvents,
  scoreEventsForUser,
  rankRecommendations,
  findFavoriteArtistEvents,
} from '../../services/recommendations'
import { curateMultipleSections, type CuratedEvent } from '../../services/recommendations/ai-curator'
import { listableEventWhere } from '../../services/recommendations/listing-region'
import { AREA_SELECT, usableArea } from '../../utils/account-area'

interface WeekendListingEvent {
  time: string
  venue: string
  title: string
  slug: string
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

export default defineEventHandler(async (event) => {
  // Verify cron authentication
  verifyCronAuth(event)

  const query = getQuery(event)
  const dryRun = query.dryRun === 'true'
  const limit = Math.min(Number(query.limit) || 100, 500)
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
    const comingUpStart = new Date(weekendEnd)
    comingUpStart.setDate(comingUpStart.getDate() + 1) // Monday after weekend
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
      region: { select: AREA_SELECT },
    } as const

    const users = await prisma.user.findMany({
      where: userWhere,
      select: userSelect,
      take: limit,
    })

    // Listings run through the next 7 days
    const weekListingEnd = new Date(now)
    weekListingEnd.setDate(weekListingEnd.getDate() + 7)
    weekListingEnd.setHours(23, 59, 59, 999)

    console.log(`[Weekly Recommendations] Processing ${users.length} users`)

    for (const listed of users) {
      results.usersProcessed++

      try {
        // The run takes minutes, so the account is read again just before
        // deciding what, if anything, to send it
        const user = await prisma.user.findUnique({ where: { id: listed.id }, select: userSelect })
        if (!user || !user.enableRecommendations || !user.isActive) {
          results.usersSkipped++
          continue
        }

        // The account's own area, or none. Nothing below guesses one.
        const area = usableArea(user.region)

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

        // Section 1: Favorite artist events (deterministic), in the account's area
        // Use 'now' to exclude events that have already started
        const favoriteArtistEvents = await findFavoriteArtistEvents(user.id, now, favoriteArtistsEnd, area.id)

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
            [area.id]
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
            [area.id]
          )

          const scoredComingUp = await scoreEventsForUser(comingUpCandidates, userProfile)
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
        const { events: upcomingAttendanceEvents, statusByEvent: attendanceMap } = await upcomingAttendance(user.id, todayStart)

        // Section 4: Full week listings for the account's area
        // Shows all events from today through next 7 days
        // Fetch all events for the user's region for the next week
        // Use 'now' to exclude events that have already started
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

        // Grouped by day in the area's timezone, with each event's attendance
        const fullWeekendListings: WeekendDayListings[] = weeklyListingDays(allWeekendEvents, area.timezone).map(day => ({
          ...day,
          events: day.events.map(e => ({ ...e, attendanceStatus: attendanceMap.get(e.id) })),
        }))

        // Check if we have any content to send
        // Attendance alone is not enough - we need recommendations OR listings
        // Attendance is supplemental info shown alongside other content
        const totalRecs = favoriteArtistEvents.length + weekendPicks.length + comingUpPicks.length
        const totalListings = fullWeekendListings.reduce((sum, day) => sum + day.events.length, 0)
        const totalAttendance = upcomingAttendanceEvents.length
        const hasTasteProfile = !!userProfile.tasteProfileEmbedding
        const runSummary = describeRun({ hasTaste: hasTasteProfile, ranked: rankedCount, region: area, listings: totalListings })
        if (totalRecs === 0 && totalListings === 0) {
          console.log(`[Weekly Recommendations] User ${user.email}: skipped, ${runSummary} (${totalAttendance} attendance events)`)
          results.usersSkipped++
          continue
        }

        console.log(
          `[Weekly Recommendations] User ${user.email}: ${favoriteArtistEvents.length} favorites, ${weekendPicks.length} weekend, ${comingUpPicks.length} coming up, ${totalAttendance} attending, ${runSummary}`
        )

        if (dryRun) {
          console.log(`[Dry Run] Would send email to ${user.email}`)
          results.emailsSent++
        } else {
          // Send the recommendation email
          const emailResult = await sendRecommendationEmail(user.email, {
            userId: user.id,
            favoriteArtistEvents,
            weekendPicks,
            comingUpPicks,
            upcomingAttendanceEvents,
            fullWeekendListings,
            isFirstEmail: !user.lastRecommendationSent,
            areaName: area.name,
            hasTasteProfile,
          })
          await pauseBetweenSends()

          if (emailResult.success) {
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

            if (logsToCreate.length > 0) {
              await prisma.recommendationLog.createMany({
                data: logsToCreate,
              })
              results.recommendationsLogged += logsToCreate.length
            }

            // Update last recommendation sent timestamp. A real weekly email
            // also ends any earlier request to choose an area, so an account
            // that loses its area again is asked once more.
            await prisma.user.update({
              where: { id: user.id },
              data: { lastRecommendationSent: new Date(), areaPromptSentAt: null },
            })
          } else if (emailResult.withheld) {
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
      `[Weekly Recommendations] Completed: ${results.emailsSent} sent, ${results.emailsFailed} failed, ${results.usersSkipped} skipped, ${results.tokensUsed} tokens`
    )

    return {
      success: true,
      dryRun,
      duration: Date.now() - start,
      results,
    }
  } catch (error) {
    console.error('[Weekly Recommendations] Fatal error:', error)
    return {
      success: false,
      dryRun,
      duration: Date.now() - start,
      results,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
})

/**
 * The events a person marked interested or going, from today on, wherever
 * they are: these are the person's own choices, not an area's listings.
 */
async function upcomingAttendance(userId: string, from: Date): Promise<{
  events: UpcomingAttendanceEvent[]
  statusByEvent: Map<string, 'INTERESTED' | 'GOING'>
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
        },
      },
    },
    orderBy: {
      event: { startsAt: 'asc' },
    },
  })

  return {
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
