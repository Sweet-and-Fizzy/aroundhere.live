/**
 * Run a hardcoded scraper by venue slug
 * POST /api/agent/run-hardcoded-scraper
 */

import prisma from '../../utils/prisma'
import { saveScrapedEvents } from '../../scrapers/save-events'
import { classifyPendingEvents } from '../../scrapers/classify-events'
import type { BaseScraper } from '../../scrapers/types'

// Import all hardcoded scrapers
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
import { cityScrapers } from '../../scrapers/city-scrapers'
import { scraperSource } from '../../scrapers/scraper-source'
import { recordScraperSuccess } from '../../utils/scraper-run-status'

// Map of venue slugs to scraper classes
const scraperRegistry: Record<string, () => BaseScraper> = {
  'iron-horse': () => new IronHorseScraper(),
  'the-drake': () => new TheDrakeScraper(),
  'new-city-brewery': () => new NewCityBreweryScraper(),
  'haze': () => new HazeScraper(),
  'parlor-room': () => new ParlorRoomScraper(),
  'de-la-luz': () => new DeLaLuzScraper(),
  'marigold-theater': () => new MarigoldScraper(),
  'progression-brewing': () => new ProgressionBrewingScraper(),
  'stone-church': () => new StoneChurchScraper(),
  'marigold-brattleboro': () => new MarigoldBrattleboroScraper(),
  'luthiers-coop': () => new LuthiersScraper(),
  'fame': () => new FameScraper(),
  ...Object.fromEntries(cityScrapers.map(scraper => [scraper.config.venueSlug, () => scraper])),
}

// Export list of venue slugs that have hardcoded scrapers
export const hardcodedScraperSlugs = Object.keys(scraperRegistry)

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const { venueSlug } = body

  if (!venueSlug) {
    throw createError({
      statusCode: 400,
      message: 'Missing required field: venueSlug',
    })
  }

  const scraperFactory = scraperRegistry[venueSlug]
  if (!scraperFactory) {
    throw createError({
      statusCode: 404,
      message: `No hardcoded scraper found for venue: ${venueSlug}`,
    })
  }

  // Get venue from database
  const venue = await prisma.venue.findUnique({
    where: { slug: venueSlug },
    include: { region: true },
  })

  if (!venue) {
    throw createError({
      statusCode: 404,
      message: `Venue not found: ${venueSlug}`,
    })
  }

  try {
    const scraper = scraperFactory()
    console.log(`[RUN-HARDCODED] Starting scraper for ${venue.name}`)

    const startTime = Date.now()
    const result = await scraper.scrape()
    const executionTime = Date.now() - startTime

    if (!result.success) {
      console.error('[RUN-HARDCODED] Scraper failed:', result.errors)
      return {
        success: false,
        error: result.errors.join(', '),
        executionTime,
      }
    }

    const source = await scraperSource(prisma, scraper.config, venue)

    // Save events
    const venueData = { id: venue.id, regionId: venue.regionId }
    const sourceData = { id: source.id, priority: source.priority }

    const saveResult = await saveScrapedEvents(
      prisma,
      result.events,
      venueData,
      sourceData,
      scraper.config.defaultAgeRestriction,
      result.failedUrls,
      result.listedThrough
    )

    // Classify newly saved events
    await classifyPendingEvents(prisma)

    await recordScraperSuccess(prisma, source.id, saveResult.accepted, result.events.length)

    console.log(`[RUN-HARDCODED] Completed: ${result.events.length} events, saved ${saveResult.saved}, updated ${saveResult.updated}, canceled ${saveResult.canceled}`)

    return {
      success: true,
      eventCount: result.events.length,
      savedCount: saveResult.saved,
      skippedCount: saveResult.skipped,
      updatedCount: saveResult.updated,
      filteredCount: saveResult.filtered,
      canceledCount: saveResult.canceled,
      executionTime,
    }
  } catch (error) {
    console.error('[RUN-HARDCODED] Error:', error)
    throw createError({
      statusCode: 500,
      message: error instanceof Error ? error.message : 'Failed to run scraper',
    })
  }
})
