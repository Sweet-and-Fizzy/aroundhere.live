/**
 * Dry run of the Boston and New York scrapers. Fetches and parses each venue's live listings
 * and prints a summary. Saves nothing and does not touch the database.
 *
 *   npx tsx scripts/dry-run-city-scrapers.ts [scraper-id ...]
 */

import { formatInTimeZone } from 'date-fns-tz'
import type { ScrapedEvent } from '../server/scrapers/types'
import { cityScrapers } from '../server/scrapers/city-scrapers'

// Ids to run, or all of them
const only = process.argv.slice(2)
const scrapers = cityScrapers.filter(scraper => only.length === 0 || only.includes(scraper.config.id))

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
  for (const scraper of scrapers) {
    const result = await scraper.scrape()
    const events = result.events
    rows.push([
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

  const header = ['Venue', 'Events', 'Date range', 'Image', 'Desc 80+', 'Ticket URL', 'No time', 'Errors']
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
