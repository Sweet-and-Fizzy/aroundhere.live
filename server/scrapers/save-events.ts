/**
 * Event saving utilities
 * Extracted from runner.ts for reuse by AI-generated scrapers
 */

import type { PrismaClient, Prisma } from '@prisma/client'
import type { ScrapedEvent } from './types'
import { findDuplicate, isSeparateListing, localDay, mergeEventData } from './dedup'
import {
  decodeHtmlEntities,
  cleanEventTitle,
  processDescriptions,
  generateSlug,
  normalizeForComparison,
} from '../utils/html'
import { cleanScrapedDescription } from './utils/sanitize'
import { isClosureNotice, titleWithoutStatus } from './utils/closure-notice'
import { notifyScraperAnomaly } from '../services/notifications'
import { similarityScore } from './dedup'

// Threshold for detecting suspicious duplicates
const DUPLICATE_SIMILARITY_THRESHOLD = 0.7

/**
 * Generate a composite key for event uniqueness when sourceUrl is not unique.
 * Uses venueId + date + time + normalized title to identify unique events.
 */
function generateCompositeKey(venueId: string, event: ScrapedEvent): string {
  const date = event.startsAt.toISOString().split('T')[0] // YYYY-MM-DD
  const time = event.startsAt.toTimeString().slice(0, 5) // HH:MM (24h format)
  const title = normalizeForComparison(event.title)
  return `${venueId}:${date}:${time}:${title}`
}

/**
 * Times to write over a saved event. A missing end or door time keeps the saved
 * one, unless the start moved: the old times belong to the old start. When the
 * scraper found no start time, every saved time stays.
 */
function updatedTimes(scraped: ScrapedEvent, savedStart?: Date) {
  if (scraped.startTimeUnknown) return {}
  const unknown = savedStart?.getTime() === scraped.startsAt.getTime() ? undefined : null
  return {
    startsAt: scraped.startsAt,
    startTimeUnknown: false,
    endsAt: scraped.endsAt ?? unknown,
    doorsAt: scraped.doorsAt ?? unknown,
  }
}

export type SaveEventResult = 'created' | 'updated' | 'skipped'

/**
 * Save a single scraped event to the database with deduplication
 * Returns 'created' for new events, 'updated' for updated events, 'skipped' for no changes
 */
export async function saveEvent(
  prisma: PrismaClient,
  scrapedEvent: ScrapedEvent,
  venue: { id: string; regionId: string },
  source: { id: string; priority: number },
  defaultAgeRestriction?: 'ALL_AGES' | 'EIGHTEEN_PLUS' | 'TWENTY_ONE_PLUS',
  scrapedStarts?: ReadonlyMap<string, Date>
): Promise<SaveEventResult> {
  // Auto-generate sourceEventId from sourceUrl if not provided
  // This is critical for the cancellation logic to work properly
  const sourceEventId = scrapedEvent.sourceEventId || scrapedEvent.sourceUrl || null

  // First, check if this exact source already has this event (by source + sourceEventId)
  if (sourceEventId) {
    const existingFromSameSource = await prisma.event.findFirst({
      where: {
        sourceId: source.id,
        sourceEventId: sourceEventId,
      },
    })

    if (existingFromSameSource) {
      // Update existing event from same source
      const descriptions = processDescriptions(cleanScrapedDescription(scrapedEvent.description))
      // Clean title after deduplication to avoid breaking matching
      const cleanedTitle = cleanEventTitle(decodeHtmlEntities(scrapedEvent.title))
      await prisma.event.update({
        where: { id: existingFromSameSource.id },
        data: {
          title: cleanedTitle,
          description: descriptions.description,
          descriptionHtml: descriptions.descriptionHtml,
          ...updatedTimes(scrapedEvent, existingFromSameSource.startsAt),
          // Refresh image/cover/ticket/age only when the scraper produced a value this
          // run, so we never clobber existing data (community-submitted image, venue
          // default, or moderator edit) with a blank.
          ...(scrapedEvent.imageUrl ? { imageUrl: scrapedEvent.imageUrl } : {}),
          ...(scrapedEvent.coverCharge ? { coverCharge: scrapedEvent.coverCharge } : {}),
          ...(scrapedEvent.ticketUrl ? { ticketUrl: scrapedEvent.ticketUrl } : {}),
          ...(scrapedEvent.ageRestriction
            ? { ageRestriction: scrapedEvent.ageRestriction }
            : {}),
          sourceUrl: scrapedEvent.sourceUrl,
          genres: scrapedEvent.genres || [],
          // If event reappears after being marked canceled, uncancel it
          isCancelled: false,
          updatedAt: new Date(),
        },
      })
      return 'updated'
    }
  }

  // Check for duplicates from other sources using fuzzy matching
  const dedupResult = await findDuplicate(
    prisma,
    scrapedEvent,
    venue.id,
    source.id,
    source.priority,
    scrapedStarts
  )

  if (dedupResult.isDuplicate && dedupResult.existingEventId) {
    console.log(`[SaveEvent] Found duplicate: "${scrapedEvent.title}" matches existing event (similarity: ${dedupResult.similarity.toFixed(2)})`)

    // Record this source as having found this event
    await prisma.eventSource.upsert({
      where: {
        eventId_sourceId: {
          eventId: dedupResult.existingEventId,
          sourceId: source.id,
        },
      },
      update: {
        sourceUrl: scrapedEvent.sourceUrl,
        sourceEventId: sourceEventId,
        scrapedAt: new Date(),
        rawData: scrapedEvent as unknown as Prisma.InputJsonValue,
      },
      create: {
        eventId: dedupResult.existingEventId,
        sourceId: source.id,
        sourceUrl: scrapedEvent.sourceUrl,
        sourceEventId: sourceEventId,
        rawData: scrapedEvent as unknown as Prisma.InputJsonValue,
      },
    })

    if (dedupResult.shouldUpdateCanonical) {
      // Same source re-scrape or higher priority source - update the canonical event
      console.log(`[SaveEvent] Updating canonical event (same source or higher priority)`)
      const canonicalDescriptions = processDescriptions(cleanScrapedDescription(scrapedEvent.description))
      // Clean title after deduplication to avoid breaking matching
      const cleanedTitle = cleanEventTitle(decodeHtmlEntities(scrapedEvent.title))
      await prisma.event.update({
        where: { id: dedupResult.existingEventId },
        data: {
          sourceId: source.id,
          sourceEventId: sourceEventId,
          sourceUrl: scrapedEvent.sourceUrl,
          title: cleanedTitle,
          description: canonicalDescriptions.description,
          descriptionHtml: canonicalDescriptions.descriptionHtml,
          ...updatedTimes(scrapedEvent, dedupResult.existingStartsAt),
          isCancelled: false,
          // Refresh image/cover/ticket/age only when the scraper produced a value this
          // run. Omitting them otherwise leaves the existing value (community-submitted
          // image, venue default, or moderator edit) untouched.
          ...(scrapedEvent.imageUrl ? { imageUrl: scrapedEvent.imageUrl } : {}),
          ...(scrapedEvent.coverCharge ? { coverCharge: scrapedEvent.coverCharge } : {}),
          ...(scrapedEvent.ticketUrl ? { ticketUrl: scrapedEvent.ticketUrl } : {}),
          ...(scrapedEvent.ageRestriction
            ? { ageRestriction: scrapedEvent.ageRestriction }
            : {}),
          genres: scrapedEvent.genres || [],
          updatedAt: new Date(),
        },
      })
      return 'updated'
    } else {
      // Lower priority source - only fill in missing data
      const existing = await prisma.event.findUnique({
        where: { id: dedupResult.existingEventId },
      })
      if (existing) {
        const updates = mergeEventData(existing, scrapedEvent)
        if (Object.keys(updates).length > 0) {
          await prisma.event.update({
            where: { id: dedupResult.existingEventId },
            data: {
              ...updates,
              updatedAt: new Date(),
            },
          })
          return 'updated'
        }
      }
    }

    return 'skipped' // Duplicate with no changes needed
  }

  // Clean title after deduplication and before saving
  const cleanedTitle = cleanEventTitle(decodeHtmlEntities(scrapedEvent.title))

  // Generate slug from cleaned title
  // Two showings on one day get the same slug, which would hide the second one's page
  const baseSlug = generateSlug(cleanedTitle, scrapedEvent.startsAt)
  const slugTaken = await prisma.event.findFirst({ where: { slug: baseSlug }, select: { id: true } })
  const slug = slugTaken ? `${baseSlug}-${Math.random().toString(36).slice(2, 6)}` : baseSlug

  // Process descriptions - preserve HTML in descriptionHtml, clean text in description
  const newDescriptions = processDescriptions(cleanScrapedDescription(scrapedEvent.description))

  // Create new event
  const event = await prisma.event.create({
    data: {
      regionId: venue.regionId,
      venueId: venue.id,
      title: cleanedTitle,
      slug,
      description: newDescriptions.description,
      descriptionHtml: newDescriptions.descriptionHtml,
      imageUrl: scrapedEvent.imageUrl,
      startsAt: scrapedEvent.startsAt,
      startTimeUnknown: scrapedEvent.startTimeUnknown ?? false,
      endsAt: scrapedEvent.endsAt,
      doorsAt: scrapedEvent.doorsAt,
      coverCharge: scrapedEvent.coverCharge,
      ageRestriction: scrapedEvent.ageRestriction || defaultAgeRestriction || 'ALL_AGES',
      ticketUrl: scrapedEvent.ticketUrl,
      genres: scrapedEvent.genres || [],
      sourceId: source.id,
      sourceUrl: scrapedEvent.sourceUrl,
      sourceEventId: sourceEventId,
      confidenceScore: 0.8,
      reviewStatus: 'APPROVED', // Scraped events are auto-approved
    },
  })

  // Also record in EventSource for tracking all sources
  await prisma.eventSource.create({
    data: {
      eventId: event.id,
      sourceId: source.id,
      sourceUrl: scrapedEvent.sourceUrl,
      sourceEventId: sourceEventId,
      rawData: scrapedEvent as unknown as Prisma.InputJsonValue,
    },
  })

  return 'created'
}

/**
 * Check if an event date is valid (not too far in future, not in past)
 * Also attempts to correct year inference errors from scrapers.
 *
 * Common problem: Scrapers see "January 15" and assign current year (2025),
 * but if we're in December 2025, it should be January 2026.
 *
 * We're conservative about corrections to avoid pushing stale listings to next year.
 * Only correct dates where the month is 1-3 months "ahead" of current month.
 * e.g., In December, only correct January/February/March dates.
 */
function isValidEventDate(startsAt: Date): { valid: boolean; reason?: string; correctedDate?: Date } {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const eventDate = new Date(startsAt.getFullYear(), startsAt.getMonth(), startsAt.getDate())

  const msPerDay = 1000 * 60 * 60 * 24
  const daysFromNow = (eventDate.getTime() - today.getTime()) / msPerDay

  // Helper: Check if event month is 1-3 months "ahead" of current month (with year wrap)
  // e.g., in December (11), January (0), February (1), March (2) are "ahead"
  const isMonthSlightlyAhead = () => {
    const currentMonth = now.getMonth()
    const eventMonth = startsAt.getMonth()
    // Calculate how many months ahead the event is (with wrap-around)
    const monthsAhead = (eventMonth - currentMonth + 12) % 12
    return monthsAhead >= 1 && monthsAhead <= 3
  }

  // Event is in the future
  if (daysFromNow >= 0) {
    // Check if it's too far in the future (>10 months ≈ 300 days)
    if (daysFromNow > 300) {
      // Try subtracting a year - maybe scraper incorrectly pushed to next year
      const correctedDate = new Date(startsAt)
      correctedDate.setFullYear(correctedDate.getFullYear() - 1)
      const correctedDaysFromNow = (correctedDate.getTime() - today.getTime()) / msPerDay

      // If corrected date is in reasonable range (-14 to 300 days), use it
      // We allow slightly past dates here since a Nov event might be just past
      if (correctedDaysFromNow >= -14 && correctedDaysFromNow <= 300) {
        return { valid: true, correctedDate }
      }

      return { valid: false, reason: 'too far in future (>10 months)' }
    }

    return { valid: true }
  }

  // Event is in the past
  const daysInPast = -daysFromNow

  // Recently past (within 2 weeks) - genuinely past event, don't correct
  if (daysInPast <= 14) {
    return { valid: false, reason: 'past event (recent)' }
  }

  // Only attempt year correction if the month is 1-3 months "ahead" of current month
  // This avoids pushing stale listings (e.g., March event still on calendar in December)
  // to next year. We only correct dates that look like year-wrap issues.
  if (isMonthSlightlyAhead()) {
    const correctedDate = new Date(startsAt)
    correctedDate.setFullYear(correctedDate.getFullYear() + 1)
    const correctedDaysFromNow = (correctedDate.getTime() - today.getTime()) / msPerDay

    // If corrected date is in reasonable future range (0-120 days / ~4 months), use it
    if (correctedDaysFromNow >= 0 && correctedDaysFromNow <= 120) {
      return { valid: true, correctedDate }
    }
  }

  return { valid: false, reason: 'past event' }
}

/** Whether a scraped title is a notice, as scraped or as it would be saved. */
function isNotice(scrapedTitle: string): boolean {
  const shown = decodeHtmlEntities(scrapedTitle)
  return isClosureNotice(shown) || isClosureNotice(cleanEventTitle(shown))
}

/**
 * A listing turned into a notice ("Trivia Night" is now "Trivia Night CANCELLED"):
 * take the saved event down and give it the notice's title and ID. A saved event
 * whose title is already a notice is left alone, so a moderator who restores one
 * is not overruled by the next scrape. Returns whether an event was taken down.
 */
async function takeDownForNotice(
  prisma: PrismaClient,
  notice: ScrapedEvent,
  sourceEventId: string,
  venueId: string,
  sourceId: string
): Promise<boolean> {
  // Title cleaning drops a leading "(CANCELED)". Keep it, so the saved title says why the event is down.
  const shown = decodeHtmlEntities(notice.title).trim()
  const cleaned = cleanEventTitle(shown)
  const title = isClosureNotice(cleaned) ? cleaned : shown
  let saved = await prisma.event.findFirst({
    where: { sourceId, venueId, sourceEventId },
    select: { id: true, title: true, isCancelled: true },
  })

  // A scraper without its own IDs keys events by title, so the notice has a new
  // ID. Find the event it is about on the same day.
  const about = titleWithoutStatus(notice.title)
  if (!saved && about) {
    const { startOfDay, endOfDay } = localDay(notice.startsAt)
    const sameDay = await prisma.event.findMany({
      where: { sourceId, venueId, isCancelled: false, startsAt: { gte: startOfDay, lte: endOfDay } },
      select: { id: true, title: true, isCancelled: true, startsAt: true },
    })
    // Closest start time first, so the notice for the 7pm showing does not take down the matinee
    const distance = (e: { startsAt: Date }) => Math.abs(e.startsAt.getTime() - notice.startsAt.getTime())
    saved = sameDay
      .filter(e => similarityScore(cleanEventTitle(e.title), about) >= 0.8)
      .sort((a, b) => distance(a) - distance(b))[0] ?? null
  }

  // A live event whose saved title is already a notice was restored by a moderator
  if (!saved || saved.isCancelled || isClosureNotice(saved.title)) return false
  await prisma.event.update({
    where: { id: saved.id },
    data: { isCancelled: true, title, sourceEventId, updatedAt: new Date() },
  })
  return true
}

/**
 * Mark events as canceled if they're no longer listed by their source.
 * Only affects future events from this specific source. Events whose own page
 * failed to load (failedUrls) are still listed, so they are left alone.
 * Returns the number of events marked as canceled.
 */
export async function markMissingEventsAsCanceled(
  prisma: PrismaClient,
  scrapedEventIds: string[],
  sourceId: string,
  venueId: string,
  failedUrls: string[] = []
): Promise<number> {
  const now = new Date()

  // Find future events from this source/venue that weren't in the scraped list
  const unseenEvents = await prisma.event.findMany({
    where: {
      sourceId,
      venueId,
      startsAt: { gte: now },
      isCancelled: false,
      // Only consider events that have a sourceEventId (so we can match them)
      sourceEventId: {
        notIn: scrapedEventIds.filter(Boolean),
        not: null,
      },
    },
    select: { id: true, title: true, startsAt: true, sourceUrl: true },
  })
  const missingEvents = unseenEvents.filter(e => !e.sourceUrl || !failedUrls.includes(e.sourceUrl))

  if (missingEvents.length === 0) {
    return 0
  }

  console.log(`[SaveEvent] Marking ${missingEvents.length} missing events as canceled:`)
  for (const event of missingEvents) {
    console.log(`  - "${event.title}" (${event.startsAt.toISOString().split('T')[0]})`)
  }

  // Mark them as canceled
  await prisma.event.updateMany({
    where: {
      id: { in: missingEvents.map(e => e.id) },
    },
    data: {
      isCancelled: true,
      updatedAt: new Date(),
    },
  })

  return missingEvents.length
}

/**
 * Save multiple scraped events and return counts. `accepted` is the number of
 * events that passed date validation and saved without error (created,
 * updated, or deduped): the scraper's usable upcoming event count.
 */
export async function saveScrapedEvents(
  prisma: PrismaClient,
  events: ScrapedEvent[],
  venue: { id: string; regionId: string },
  source: { id: string; priority: number },
  defaultAgeRestriction?: 'ALL_AGES' | 'EIGHTEEN_PLUS' | 'TWENTY_ONE_PLUS',
  failedUrls: string[] = []
): Promise<{
  saved: number
  skipped: number
  updated: number
  filtered: number
  /** Listings that say the venue is closed or an event is off. Never saved as events. */
  notices: number
  canceled: number
  accepted: number
  scrapedStarts: ReadonlyMap<string, Date>
}> {
  let saved = 0
  let skipped = 0
  let updated = 0
  let filtered = 0
  let notices = 0
  let errored = 0

  // Track sourceEventIds for cancellation detection
  const scrapedSourceEventIds: string[] = []

  // Validate everything first: saving needs to know which other events are in this scrape
  const eventsToSave: ScrapedEvent[] = []

  for (const event of events) {
    try {
      // Validate event date (may return corrected date for year inference errors)
      const dateCheck = isValidEventDate(event.startsAt)
      if (!dateCheck.valid) {
        console.log(`[SaveEvent] Filtering out "${event.title}": ${dateCheck.reason}`)
        filtered++
        continue
      }

      // Apply date correction if the validator detected a year inference error
      let eventWithCorrectedDate = event
      if (dateCheck.correctedDate) {
        console.log(`[SaveEvent] Correcting year for "${event.title}": ${event.startsAt.toISOString().split('T')[0]} -> ${dateCheck.correctedDate.toISOString().split('T')[0]}`)
        eventWithCorrectedDate = { ...event, startsAt: dateCheck.correctedDate }
      }

      // Always generate a composite key if scraper doesn't provide sourceEventId.
      // This ensures proper deduplication even when fuzzy matching would catch it,
      // by allowing exact ID matching which is more reliable.
      const sourceEventId =
        eventWithCorrectedDate.sourceEventId || generateCompositeKey(venue.id, eventWithCorrectedDate)

      // "CLOSED FOR CHRISTMAS DAY" and "Trivia Night CANCELLED" are notices, not events.
      // The listing is still on the calendar, so it counts as scraped.
      if (isNotice(event.title)) {
        const tookDown = await takeDownForNotice(prisma, eventWithCorrectedDate, sourceEventId, venue.id, source.id)
        console.log(`[SaveEvent] "${event.title}" is a closure notice${tookDown ? ', took its event down' : ''}`)
        scrapedSourceEventIds.push(sourceEventId)
        notices++
        continue
      }

      // Track the sourceEventId for cancellation detection
      scrapedSourceEventIds.push(sourceEventId)
      eventsToSave.push({ ...eventWithCorrectedDate, sourceEventId })
    } catch (error) {
      console.error(`[SaveEvent] Error preparing event: ${event.title}`, error)
      skipped++
      errored++
    }
  }

  const scrapedStarts = new Map(eventsToSave.map(e => [e.sourceEventId!, e.startsAt]))

  for (const eventToSave of eventsToSave) {
    try {
      const result = await saveEvent(prisma, eventToSave, venue, source, defaultAgeRestriction, scrapedStarts)
      console.log(`[SaveEvent] "${eventToSave.title}" -> ${result}`)
      if (result === 'created') {
        saved++
      } else if (result === 'updated') {
        updated++
      } else {
        skipped++
      }
    } catch (error) {
      console.error(`[SaveEvent] Error saving event: ${eventToSave.title}`, error)
      skipped++
      errored++
    }
  }

  // Mark events that are no longer listed as canceled
  // Safety: Only run cancellation if we found a reasonable number of events
  // This prevents mass cancellation when a scraper fails to load the page
  let canceled = 0
  if (scrapedSourceEventIds.length >= 3) {
    canceled = await markMissingEventsAsCanceled(
      prisma,
      scrapedSourceEventIds,
      source.id,
      venue.id,
      failedUrls
    )
  } else if (scrapedSourceEventIds.length === 0) {
    console.log(`[SaveEvent] Skipping cancellation check - no events scraped (scraper may have failed)`)
  } else {
    console.log(`[SaveEvent] Skipping cancellation check - only ${scrapedSourceEventIds.length} events scraped (below threshold)`)
  }

  console.log(`[SaveEvent] Summary: saved=${saved}, updated=${updated}, skipped=${skipped}, filtered=${filtered}, notices=${notices}, canceled=${canceled}`)
  // A notice is the scraper reading the calendar correctly, so it counts as accepted
  return { saved, skipped, updated, filtered, notices, canceled, accepted: saved + updated + skipped - errored + notices, scrapedStarts }
}

/**
 * Metadata about the source for anomaly detection/alerting
 */
export interface SourceMetadata {
  sourceId: string
  sourceName: string
  venueName: string
}

/**
 * Detect suspicious duplicates created by a scraper run.
 * Looks for events just created that have similar titles to pre-existing events
 * at the same venue on the same day. Pass the run's scrapedStarts so events the
 * source lists separately (a matinee and an evening show) aren't flagged.
 *
 * Returns list of potential duplicate pairs for alerting.
 */
export async function detectSuspiciousDuplicates(
  prisma: PrismaClient,
  sourceId: string,
  venueId: string,
  runStartTime: Date,
  scrapedStarts: ReadonlyMap<string, Date> = new Map()
): Promise<Array<{ newEvent: { id: string; title: string; startsAt: Date }; existingEvent: { id: string; title: string; startsAt: Date }; similarity: number }>> {
  // Find events created by this source during this run
  const newEvents = await prisma.event.findMany({
    where: {
      sourceId,
      venueId,
      createdAt: { gte: runStartTime },
    },
    select: {
      id: true,
      title: true,
      startsAt: true,
    },
  })

  if (newEvents.length === 0) {
    return []
  }

  const suspiciousPairs: Array<{
    newEvent: { id: string; title: string; startsAt: Date }
    existingEvent: { id: string; title: string; startsAt: Date }
    similarity: number
  }> = []

  // For each new event, check if there's a similar pre-existing event
  for (const newEvent of newEvents) {
    const { startOfDay, endOfDay } = localDay(newEvent.startsAt)

    // Find pre-existing events at same venue on same day
    const existingEvents = await prisma.event.findMany({
      where: {
        venueId,
        id: { not: newEvent.id },
        startsAt: { gte: startOfDay, lte: endOfDay },
        createdAt: { lt: runStartTime }, // Created before this run
      },
      select: {
        id: true,
        title: true,
        startsAt: true,
        sourceId: true,
        sourceEventId: true,
      },
    })

    // Check title similarity
    for (const existing of existingEvents) {
      if (isSeparateListing(existing, newEvent.startsAt, sourceId, scrapedStarts)) continue
      const similarity = similarityScore(newEvent.title, existing.title)
      if (similarity >= DUPLICATE_SIMILARITY_THRESHOLD) {
        suspiciousPairs.push({
          newEvent,
          existingEvent: existing,
          similarity,
        })
      }
    }
  }

  return suspiciousPairs
}

/**
 * Handle detected duplicates: pause notifications for source and alert admins
 */
export async function handleSuspiciousDuplicates(
  prisma: PrismaClient,
  sourceMetadata: SourceMetadata,
  duplicates: Array<{ newEvent: { id: string; title: string; startsAt: Date }; existingEvent: { id: string; title: string; startsAt: Date }; similarity: number }>
): Promise<void> {
  if (duplicates.length === 0) {
    return
  }

  const reason = `Detected ${duplicates.length} potential duplicate event(s) that should have matched existing events`

  // Pause notifications for this source
  await prisma.source.update({
    where: { id: sourceMetadata.sourceId },
    data: {
      notificationsPaused: true,
      notificationsPausedAt: new Date(),
      notificationsPausedReason: reason,
    },
  })

  console.log(`[SaveEvent] Paused notifications for source ${sourceMetadata.sourceName}: ${reason}`)

  // Build sample titles for alert
  const sampleTitles = duplicates.slice(0, 5).map(d =>
    `"${d.newEvent.title}" ≈ "${d.existingEvent.title}" (${(d.similarity * 100).toFixed(0)}%)`
  )

  // Alert admins
  await notifyScraperAnomaly({
    sourceId: sourceMetadata.sourceId,
    sourceName: sourceMetadata.sourceName,
    venueName: sourceMetadata.venueName,
    anomalyType: 'duplicate_spike',
    severity: duplicates.length >= 3 ? 'critical' : 'warning',
    message: reason,
    details: {
      eventsCreated: duplicates.length,
      eventsUpdated: 0,
      eventsSkipped: 0,
      sampleTitles,
      timestamp: new Date(),
    },
  })
}

