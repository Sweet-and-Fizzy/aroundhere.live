/**
 * Dry run of the Boston and New York scrapers (AEG / Bowery Presents feed and
 * The Events Calendar REST API). Fetches and parses each venue's live listings
 * and prints a summary. Saves nothing and does not touch the database.
 *
 *   npx tsx scripts/dry-run-city-scrapers.ts
 */

import { formatInTimeZone } from 'date-fns-tz'
import type { BaseScraper, ScrapedEvent } from '../server/scrapers/types'
import { RoadrunnerScraper } from '../server/scrapers/venues/roadrunner'
import { RoyaleScraper } from '../server/scrapers/venues/royale'
import { TheSinclairScraper } from '../server/scrapers/venues/the-sinclair'
import { BrooklynSteelScraper } from '../server/scrapers/venues/brooklyn-steel'
import { RacketScraper } from '../server/scrapers/venues/racket'
import { Terminal5Scraper } from '../server/scrapers/venues/terminal-5'
import { WebsterHallScraper } from '../server/scrapers/venues/webster-hall'
import { MrDooleysScraper } from '../server/scrapers/venues/mr-dooleys'
import { GreenDragonTavernScraper } from '../server/scrapers/venues/green-dragon-tavern'
import { TheRockwellScraper } from '../server/scrapers/venues/the-rockwell'
import { BrooklynMusicKitchenScraper } from '../server/scrapers/venues/brooklyn-music-kitchen'
import { PangeaScraper } from '../server/scrapers/venues/pangea'
import { ZincBarScraper } from '../server/scrapers/venues/zinc-bar'

const scrapers: Array<{ city: string; adapter: string; scraper: BaseScraper }> = [
  { city: 'Boston', adapter: 'AEG', scraper: new RoadrunnerScraper() },
  { city: 'Boston', adapter: 'AEG', scraper: new RoyaleScraper() },
  { city: 'Boston', adapter: 'AEG', scraper: new TheSinclairScraper() },
  { city: 'NYC', adapter: 'AEG', scraper: new BrooklynSteelScraper() },
  { city: 'NYC', adapter: 'AEG', scraper: new RacketScraper() },
  { city: 'NYC', adapter: 'AEG', scraper: new Terminal5Scraper() },
  { city: 'NYC', adapter: 'AEG', scraper: new WebsterHallScraper() },
  { city: 'Boston', adapter: 'Tribe', scraper: new MrDooleysScraper() },
  { city: 'Boston', adapter: 'Tribe', scraper: new GreenDragonTavernScraper() },
  { city: 'Boston', adapter: 'Tribe', scraper: new TheRockwellScraper() },
  { city: 'NYC', adapter: 'Tribe', scraper: new BrooklynMusicKitchenScraper() },
  { city: 'NYC', adapter: 'Tribe', scraper: new PangeaScraper() },
  { city: 'NYC', adapter: 'Tribe', scraper: new ZincBarScraper() },
]

const visibleLength = (html: string | undefined) =>
  (html ?? '').replace(/<[^>]+>/g, ' ').replace(/&[#\w]+;/g, ' ').replace(/\s+/g, ' ').trim().length

function share(events: ScrapedEvent[], test: (event: ScrapedEvent) => boolean): string {
  if (events.length === 0) return '-'
  return `${Math.round((events.filter(test).length / events.length) * 100)}%`
}

function dateRange(events: ScrapedEvent[], timezone: string): string {
  if (events.length === 0) return '-'
  const times = events.map(e => e.startsAt.getTime())
  const day = (ms: number) => formatInTimeZone(new Date(ms), timezone, 'yyyy-MM-dd')
  return `${day(Math.min(...times))} to ${day(Math.max(...times))}`
}

async function main() {
  const rows: string[][] = []
  const errors: string[] = []

  // One venue at a time; the fetch helper also spaces requests to each host
  for (const { city, adapter, scraper } of scrapers) {
    const result = await scraper.scrape()
    const events = result.events
    rows.push([
      city,
      adapter,
      scraper.config.name,
      String(events.length),
      dateRange(events, scraper.config.timezone),
      share(events, e => !!e.imageUrl),
      share(events, e => visibleLength(e.description) >= 80),
      share(events, e => !!e.ticketUrl),
      share(events, e => !!e.startTimeUnknown),
      String(result.errors.length),
    ])
    for (const error of result.errors) errors.push(`${scraper.config.name}: ${error}`)
  }

  const header = ['City', 'Adapter', 'Venue', 'Events', 'Date range', 'Image', 'Desc 80+', 'Ticket URL', 'No time', 'Errors']
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map(r => r[i]!.length)))
  const line = (cells: string[]) => `| ${cells.map((c, i) => c.padEnd(widths[i]!)).join(' | ')} |`
  console.log('\n' + line(header))
  console.log(`|${widths.map(w => '-'.repeat(w + 2)).join('|')}|`)
  for (const row of rows) console.log(line(row))

  console.log(errors.length > 0 ? `\nErrors:\n${errors.map(e => `  ${e}`).join('\n')}` : '\nNo parse errors.')
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
