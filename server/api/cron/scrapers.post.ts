/**
 * Cron endpoint for running all scrapers
 * POST /api/cron/scrapers
 *
 * Authentication: Requires CRON_SECRET token via query param or header
 *
 * Add to server crontab:
 *   Run all scrapers daily at 4am: 0 4 * * * curl -sX POST "http://localhost:3000/api/cron/scrapers?token=$CRON_SECRET"
 */

import { Prisma } from '@prisma/client'
import prisma from '../../utils/prisma'
import { verifyCronAuth } from '../../utils/cron-auth'
import { executeScraperCode } from '../../services/agent/executor'
import { saveScrapedEvents, detectSuspiciousDuplicates, handleSuspiciousDuplicates } from '../../scrapers/save-events'
import { classifyPendingEvents } from '../../scrapers/classify-events'
import { recordScraperSuccess, recordScraperFailure, shouldAlertScraperFailure } from '../../utils/scraper-run-status'
import { detectEventCollapse } from '../../utils/scraper-health'
import type { AgeRestriction, BaseScraper, ScrapedEvent } from '../../scrapers/types'

// Import hardcoded scrapers
import { scrapeFreakscene } from '../../scrapers/reviews/freakscene'
import { notifyNewReviews, notifyUnclassifiedEvents, notifyScraperFailure, sendSlackNotification } from '../../services/notifications'
import { onSchedule, orderForRun, runWithinLimit, SCRAPER_RUN_LIMIT_MS, type RunCandidate } from '../../utils/scraper-run-plan'
import { IronHorseScraper } from '../../scrapers/venues/iron-horse'
import { TheDrakeScraper } from '../../scrapers/venues/the-drake'
import { NewCityBreweryScraper } from '../../scrapers/venues/new-city-brewery'
import { HazeScraper } from '../../scrapers/venues/haze'
import { ParlorRoomScraper } from '../../scrapers/venues/parlor-room'
import { DeLaLuzScraper } from '../../scrapers/venues/de-la-luz'
import { MarigoldScraper } from '../../scrapers/venues/marigold'
import { ProgressionBrewingScraper } from '../../scrapers/venues/progression-brewing'
import { StoneChurchScraper } from '../../scrapers/venues/stone-church'
import { MarigoldBrattleboroScraper } from '../../scrapers/venues/marigold-brattleboro'
import { LuthiersScraper } from '../../scrapers/venues/luthiers'
import { FameScraper } from '../../scrapers/venues/fame'
import { DailyOperationScraper } from '../../scrapers/venues/daily-operation'
import { TheHeavyCultureCoopScraper } from '../../scrapers/venues/the-heavy-culture-coop'
import { QuonkScraper } from '../../scrapers/venues/quonk'
import { cityScrapers } from '../../scrapers/city-scrapers'
import { DoubleEdgeTheatreScraper } from '../../scrapers/venues/double-edge-theatre'

interface ScraperResult {
  name: string
  success: boolean
  eventsFound: number
  eventsSaved: number
  eventsSkipped: number
  eventsCanceled: number
  duration: number
  error?: string
  consecutiveFailures?: number
}

interface ScraperJob extends RunCandidate {
  run: () => Promise<void>
}

/**
 * Save a successful scrape's events and record the run. A run whose events
 * collapsed to zero while saved events are still upcoming is recorded as a failure.
 */
async function saveAndRecordRun(
  events: ScrapedEvent[],
  source: { id: string; name: string; priority: number; lastEventCount: number | null },
  venue: { id: string; regionId: string; name: string },
  scraperStart: number,
  // For events that do not state an age
  defaultAgeRestriction?: AgeRestriction,
  failedUrls: string[] = [],
  listedThrough?: Date
): Promise<ScraperResult> {
  const runStartTime = new Date()
  const saveResult = await saveScrapedEvents(
    prisma,
    events,
    { id: venue.id, regionId: venue.regionId },
    { id: source.id, priority: source.priority },
    defaultAgeRestriction,
    failedUrls,
    listedThrough
  )

  // Check for suspicious duplicates and pause notifications if found
  if (saveResult.saved > 0) {
    const duplicates = await detectSuspiciousDuplicates(
      prisma,
      source.id,
      venue.id,
      runStartTime,
      saveResult.scrapedStarts
    )
    if (duplicates.length > 0) {
      await handleSuspiciousDuplicates(prisma, {
        sourceId: source.id,
        sourceName: source.name,
        venueName: venue.name,
      }, duplicates)
    }
  }

  const counts = {
    eventsFound: events.length,
    eventsSaved: saveResult.saved,
    eventsSkipped: saveResult.skipped,
    eventsCanceled: saveResult.canceled,
    duration: Date.now() - scraperStart,
  }

  // Future events we already have but this run didn't return; only needed when it returned nothing
  const strandedCount = saveResult.accepted > 0
    ? 0
    : await prisma.event.count({
        where: {
          startsAt: { gte: new Date() },
          isCancelled: false,
          eventSources: { some: { sourceId: source.id } },
        },
      })
  const collapseError = detectEventCollapse(source.lastEventCount, saveResult.accepted, strandedCount)
  if (collapseError) {
    const failures = await recordScraperFailure(prisma, source.id)
    return { name: source.name, success: false, ...counts, error: collapseError, consecutiveFailures: failures }
  }

  await recordScraperSuccess(prisma, source.id, saveResult.accepted, events.length)
  return { name: source.name, success: true, ...counts }
}

export default defineEventHandler(async (event) => {
  // Verify cron authentication
  verifyCronAuth(event)

  const start = Date.now()
  const results: ScraperResult[] = []

  console.log('[Cron] Starting scraper run...')

  // 1. Run hardcoded scrapers
  const hardcodedScrapers = [
    new IronHorseScraper(),
    new TheDrakeScraper(),
    new NewCityBreweryScraper(),
    new HazeScraper(),
    new ParlorRoomScraper(),
    new DeLaLuzScraper(),
    new MarigoldScraper(),
    new ProgressionBrewingScraper(),
    new StoneChurchScraper(),
    new MarigoldBrattleboroScraper(),
    new LuthiersScraper(),
    new FameScraper(),
    new DailyOperationScraper(),
    new TheHeavyCultureCoopScraper(),
    new DoubleEdgeTheatreScraper(),
    new QuonkScraper(),
    ...cityScrapers,
  ]

  const runHardcoded = async (scraper: typeof hardcodedScrapers[number]) => {
    const scraperStart = Date.now()
    try {
      const result = await (scraper as BaseScraper).scrape()

      if (result.success) {
        // Get or create the source (a missing source row would otherwise silently drop events)
        const source = await prisma.source.upsert({
          where: { slug: scraper.config.id },
          update: {},
          create: {
            name: scraper.config.name,
            slug: scraper.config.id,
            type: 'SCRAPER',
            category: scraper.config.category || 'OTHER',
            priority: scraper.config.priority || 50,
            trustScore: 0.8,
            website: scraper.config.url,
          },
        })
        const venue = await prisma.venue.findUnique({
          where: { slug: scraper.config.venueSlug },
        })

        if (source && venue) {
          results.push(await saveAndRecordRun(result.events, source, venue, scraperStart, scraper.config.defaultAgeRestriction, result.failedUrls, result.listedThrough))
        }
      } else {
        // Update source status on failure
        const source = await prisma.source.findUnique({
          where: { slug: scraper.config.id },
        })
        const failures = source ? await recordScraperFailure(prisma, source.id) : undefined

        results.push({
          name: scraper.config.name,
          success: false,
          eventsFound: 0,
          eventsSaved: 0,
          eventsSkipped: 0,
          eventsCanceled: 0,
          duration: Date.now() - scraperStart,
          error: result.errors?.[0] || 'Unknown error',
          consecutiveFailures: failures,
        })
      }
    } catch (error) {
      // Update source status on exception
      const source = await prisma.source.findUnique({
        where: { slug: scraper.config.id },
      })
      const failures = source ? await recordScraperFailure(prisma, source.id) : undefined

      results.push({
        name: scraper.config.name,
        success: false,
        eventsFound: 0,
        eventsSaved: 0,
        eventsSkipped: 0,
        eventsCanceled: 0,
        duration: Date.now() - scraperStart,
        error: error instanceof Error ? error.message : 'Unknown error',
        consecutiveFailures: failures,
      })
    }
  }

  // 2. Run AI-generated scrapers
  const aiSources = await prisma.source.findMany({
    where: {
      isActive: true,
      config: { not: Prisma.JsonNull },
    },
  })

  console.log(`[Cron] Found ${aiSources.length} AI sources to process`)

  // A scraper is tied to its venue by id. This first read is only for the order of the run
  const aiVenueIds = aiSources
    .map(s => (s.config as Record<string, unknown> | null)?.venueId)
    .filter((id): id is string => typeof id === 'string')
  const aiVenues = await prisma.venue.findMany({
    where: { id: { in: aiVenueIds } },
    include: { region: { select: { timezone: true, isPublic: true } } },
  })
  const aiVenuesById = new Map(aiVenues.map(v => [v.id, v]))

  const runAi = async (source: typeof aiSources[number], config: Record<string, unknown>) => {
    console.log(`[Cron] Running AI scraper: ${source.name}`)
    const scraperStart = Date.now()
    try {
      // Read again now: the venue may have moved region since the run began
      const venue = await prisma.venue.findUnique({
        where: { id: config.venueId as string },
        include: { region: { select: { timezone: true } } },
      })
      if (!venue) {
        console.log(`[Cron] Skipping AI source ${source.name}: venue not found`)
        return
      }

      const timezone = venue.region?.timezone || 'America/New_York'

      const result = await executeScraperCode(
        config.generatedCode as string,
        (source.website || config.url || '') as string,
        timezone,
        // 5 minutes: detail-page scrapers (e.g. Academy of Music) legitimately run ~3min
        300000
      )

      if (result.success) {
        const events: ScrapedEvent[] = (result.data as ScrapedEvent[]) ?? []
        results.push(await saveAndRecordRun(events, source, venue, scraperStart))
      } else {
        const failures = await recordScraperFailure(prisma, source.id)

        results.push({
          name: source.name,
          success: false,
          eventsFound: 0,
          eventsSaved: 0,
          eventsSkipped: 0,
          eventsCanceled: 0,
          duration: Date.now() - scraperStart,
          error: result.error || 'Unknown error',
          consecutiveFailures: failures,
        })
      }
    } catch (error) {
      const failures = await recordScraperFailure(prisma, source.id).catch(() => undefined)

      results.push({
        name: source.name,
        success: false,
        eventsFound: 0,
        eventsSaved: 0,
        eventsSkipped: 0,
        eventsCanceled: 0,
        duration: Date.now() - scraperStart,
        error: error instanceof Error ? error.message : 'Unknown error',
        consecutiveFailures: failures,
      })
    }
  }

  // Public regions first, and nothing started once the time is used
  const jobs: ScraperJob[] = []
  for (const scraper of onSchedule(hardcodedScrapers)) {
    const [source, venue] = await Promise.all([
      prisma.source.findUnique({ where: { slug: scraper.config.id }, select: { lastRunAt: true } }),
      prisma.venue.findUnique({ where: { slug: scraper.config.venueSlug }, select: { region: { select: { isPublic: true } } } }),
    ])
    if (!venue) {
      // Its events would have nowhere to go. Counted as a failure so it is noticed.
      console.log(`[Cron] Skipping ${scraper.config.name}: no venue at ${scraper.config.venueSlug}`)
      const known = await prisma.source.findUnique({ where: { slug: scraper.config.id }, select: { id: true } })
      results.push({
        name: scraper.config.name,
        success: false,
        eventsFound: 0,
        eventsSaved: 0,
        eventsSkipped: 0,
        eventsCanceled: 0,
        duration: 0,
        error: `No venue with the address ${scraper.config.venueSlug}`,
        consecutiveFailures: known ? await recordScraperFailure(prisma, known.id) : undefined,
      })
      continue
    }
    jobs.push({
      name: scraper.config.name,
      isPublic: venue.region.isPublic,
      lastRunAt: source?.lastRunAt ?? null,
      run: () => runHardcoded(scraper),
    })
  }
  for (const source of aiSources) {
    const config = source.config as Record<string, unknown> | null
    if (!config?.generatedCode || !config?.venueId) {
      console.log(`[Cron] Skipping AI source ${source.name}: missing generatedCode or venueId`)
      continue
    }
    const venue = aiVenuesById.get(config.venueId as string)
    if (!venue) {
      console.log(`[Cron] Skipping AI source ${source.name}: venue not found`)
      continue
    }
    jobs.push({ name: source.name, isPublic: venue.region.isPublic, lastRunAt: source.lastRunAt, run: () => runAi(source, config) })
  }

  const leftForNextRun = await runWithinLimit(orderForRun(jobs), job => job.run(), { startedAt: start })
  if (leftForNextRun.length > 0) {
    const names = leftForNextRun.map(job => job.name)
    console.log(`[Cron] Out of time; not started: ${names.join(', ')}`)
    try {
      await sendSlackNotification(
        `:hourglass: Scraper run stopped at its ${SCRAPER_RUN_LIMIT_MS / 60_000}-minute limit. ${names.length} not started this time: ${names.join(', ')}`
      )
    } catch (notifyError) {
      console.error('[Cron] Failed to notify about scrapers left for the next run', notifyError)
    }
  }

  // 3. Scrape review sources
  let reviewStats = { newReviews: 0, artistMatches: 0, duration: 0 }
  const reviewStart = Date.now()
  try {
    const anthropicApiKey = process.env.ANTHROPIC_API_KEY
    if (anthropicApiKey) {
      const reviewResult = await scrapeFreakscene(prisma, anthropicApiKey)
      reviewStats = { ...reviewResult, duration: Date.now() - reviewStart }
      console.log(`[Cron] Freakscene: ${reviewResult.newReviews} new reviews, ${reviewResult.artistMatches} artist matches`)

      // Notify about new reviews with artist matches
      await notifyNewReviews({
        source: 'Freakscene',
        newReviews: reviewResult.newReviews,
        artistMatches: reviewResult.artistMatches,
      })
    }
  } catch (error) {
    console.error('[Cron] Freakscene scraper error:', error instanceof Error ? error.message : error)
  }

  // 4. Classify any new events
  await classifyPendingEvents(prisma)

  // 5. Check for any remaining unclassified events and alert
  const unclassifiedEvents = await prisma.event.findMany({
    where: {
      isMusic: null,
      startsAt: { gte: new Date() },
      isCancelled: false,
    },
    select: { title: true },
    take: 10,
  })

  if (unclassifiedEvents.length > 0) {
    const totalUnclassified = await prisma.event.count({
      where: {
        isMusic: null,
        startsAt: { gte: new Date() },
        isCancelled: false,
      },
    })

    await notifyUnclassifiedEvents({
      count: totalUnclassified,
      sampleTitles: unclassifiedEvents.map(e => e.title),
    })
  }

  const totalDuration = Date.now() - start
  const successful = results.filter(r => r.success).length
  const failed = results.filter(r => !r.success).length
  const totalSaved = results.reduce((sum, r) => sum + r.eventsSaved, 0)

  console.log(`[Cron] Scraper run complete: ${successful} succeeded, ${failed} failed, ${totalSaved} events saved in ${totalDuration}ms`)

  // 6. Notify about failed scrapers (first failure and third in a row; the daily digest covers the rest)
  const failedResults = results.filter(r => !r.success && shouldAlertScraperFailure(r.consecutiveFailures))
  for (const failure of failedResults) {
    try {
      await notifyScraperFailure({
        sourceId: '',
        sourceName: failure.name,
        venueName: failure.name,
        error: failure.error || 'Unknown error',
        consecutiveFailures: failure.consecutiveFailures || 1,
        lastSuccessAt: undefined,
      })
    } catch (notifyError) {
      console.error(`[Cron] Failed to notify about scraper failure: ${failure.name}`, notifyError)
    }
  }

  return {
    timestamp: new Date().toISOString(),
    duration: totalDuration,
    summary: {
      total: results.length,
      successful,
      failed,
      eventsSaved: totalSaved,
    },
    reviews: reviewStats,
    leftForNextRun: leftForNextRun.map(job => job.name),
    results,
  }
})
