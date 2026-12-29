/**
 * Runs the built-in scrapers of new venues one after another and sorts each
 * venue's events before the next starts, so a new area fills without making the
 * nightly run long. Venues that have already had a good run are passed over, so
 * a fill that was cut off carries on where it stopped.
 *
 * On the live server, inside the app container:
 *   npx tsx scripts/fill-venues.ts brooklyn manhattan     areas, by their address name
 *   npx tsx scripts/fill-venues.ts --list brooklyn        only say what would run
 */

import 'dotenv/config'
import prisma from '../server/utils/prisma'
import { cityScrapers } from '../server/scrapers/city-scrapers'
import { classifyPendingEvents } from '../server/scrapers/classify-events'
import { saveScrapedEvents } from '../server/scrapers/save-events'
import { scraperSource } from '../server/scrapers/scraper-source'
import { recordScraperFailure, recordScraperSuccess } from '../server/utils/scraper-run-status'

async function main() {
  const listOnly = process.argv.includes('--list')
  const areas = process.argv.slice(2).filter(arg => !arg.startsWith('-'))
  const mistyped = process.argv.slice(2).filter(arg => arg.startsWith('-') && arg !== '--list')
  if (mistyped.length > 0) throw new Error(`Not an option: ${mistyped.join(', ')}`)
  if (areas.length === 0) throw new Error('Name at least one area, such as brooklyn')

  const regions = await prisma.region.findMany({ where: { slug: { in: areas } }, select: { slug: true } })
  const unknown = areas.filter(area => !regions.some(region => region.slug === area))
  if (unknown.length > 0) throw new Error(`No such area: ${unknown.join(', ')}`)

  const venues = await prisma.venue.findMany({
    where: { isActive: true, region: { slug: { in: areas } } },
    select: { id: true, name: true, slug: true, regionId: true },
  })
  const done = new Set((await prisma.source.findMany({
    where: { slug: { in: cityScrapers.map(scraper => scraper.config.id) }, lastRunStatus: 'success' },
    select: { slug: true },
  })).map(source => source.slug))

  const jobs = cityScrapers.flatMap((scraper) => {
    const venue = venues.find(venue => venue.slug === scraper.config.venueSlug)
    return venue && scraper.config.enabled && !done.has(scraper.config.id) ? [{ scraper, venue }] : []
  })
  console.log(`[Fill] ${jobs.length} venues to run: ${jobs.map(job => job.venue.name).join(', ')}`)
  if (listOnly) return

  const failed: string[] = []
  for (const [index, { scraper, venue }] of jobs.entries()) {
    const at = `${index + 1} of ${jobs.length}, ${venue.name}`
    try {
      const result = await scraper.scrape()
      const source = await scraperSource(prisma, scraper.config, venue)
      if (!result.success) {
        await recordScraperFailure(prisma, source.id)
        throw new Error(result.errors.join(', '))
      }
      const saved = await saveScrapedEvents(
        prisma,
        result.events,
        { id: venue.id, regionId: venue.regionId },
        { id: source.id, priority: source.priority },
        scraper.config.defaultAgeRestriction,
        result.failedUrls,
        result.listedThrough,
      )
      // Before the run is recorded as good, so one cut off here is done again
      await classifyPendingEvents(prisma)
      await recordScraperSuccess(prisma, source.id, saved.accepted, result.events.length)
      console.log(`[Fill] ${at}: ${saved.saved} new events`)
    } catch (error) {
      failed.push(venue.name)
      console.error(`[Fill] ${at}: failed. ${error instanceof Error ? error.message : error}`)
    }
  }
  console.log(`[Fill] Finished. ${jobs.length - failed.length} filled${failed.length > 0 ? `, ${failed.length} failed: ${failed.join(', ')}. Run it again to retry them.` : '.'}`)
  if (failed.length > 0) process.exitCode = 1
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
