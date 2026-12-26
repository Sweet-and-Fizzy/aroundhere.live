/**
 * Runs each hardcoded venue scraper against its live site without saving, and
 * reports what the save step's date check would do with every event: keep it,
 * move its year, or drop it. Pass scraper ids to run only those.
 *
 *   npx tsx scripts/dry-run-scraper-dates.ts [iron-horse the-drake ...]
 */
import { chromium } from 'playwright'
import { checkEventDate } from '../server/scrapers/utils/event-date'
import type { BaseScraper } from '../server/scrapers/types'
import { IronHorseScraper } from '../server/scrapers/venues/iron-horse'
import { TheDrakeScraper } from '../server/scrapers/venues/the-drake'
import { NewCityBreweryScraper } from '../server/scrapers/venues/new-city-brewery'
import { HazeScraper } from '../server/scrapers/venues/haze'
import { ParlorRoomScraper } from '../server/scrapers/venues/parlor-room'
import { DeLaLuzScraper } from '../server/scrapers/venues/de-la-luz'
import { MarigoldScraper } from '../server/scrapers/venues/marigold'
import { ProgressionBrewingScraper } from '../server/scrapers/venues/progression-brewing'
import { StoneChurchScraper } from '../server/scrapers/venues/stone-church'
import { MarigoldBrattleboroScraper } from '../server/scrapers/venues/marigold-brattleboro'
import { FameScraper } from '../server/scrapers/venues/fame'
import { LuthiersScraper } from '../server/scrapers/venues/luthiers'
import { DailyOperationScraper } from '../server/scrapers/venues/daily-operation'
import { TheHeavyCultureCoopScraper } from '../server/scrapers/venues/the-heavy-culture-coop'
import { QuonkScraper } from '../server/scrapers/venues/quonk'

const all: BaseScraper[] = [
  new IronHorseScraper(), new TheDrakeScraper(), new NewCityBreweryScraper(), new HazeScraper(),
  new ParlorRoomScraper(), new DeLaLuzScraper(), new MarigoldScraper(), new ProgressionBrewingScraper(),
  new StoneChurchScraper(), new MarigoldBrattleboroScraper(), new FameScraper(), new LuthiersScraper(),
  new DailyOperationScraper(), new TheHeavyCultureCoopScraper(), new QuonkScraper(),
]

// On a laptop without Playwright's own Chromium, use the installed Chrome
const launch = chromium.launch.bind(chromium)
chromium.launch = (options = {}) => launch({ ...options, channel: 'chrome' })

const only = process.argv.slice(2)
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

async function main() {
  const now = new Date()
  for (const scraper of all) {
    if (only.length && !only.includes(scraper.config.id)) continue
    const started = Date.now()
    try {
      const result = await scraper.scrape()
      const events = result.events
      let kept = 0
      const moved: string[] = []
      const dropped: string[] = []
      for (const e of events) {
        const check = checkEventDate(e.startsAt, now, { yearGiven: e.yearGiven })
        if (!check.valid) dropped.push(`${day(e.startsAt)} ${e.title.slice(0, 40)} (${check.reason})`)
        else if (check.correctedDate) moved.push(`${day(e.startsAt)} -> ${day(check.correctedDate)} ${e.title.slice(0, 40)}`)
        else kept++
      }
      const dates = events.map(e => e.startsAt.getTime()).sort((a, b) => a - b)
      const range = dates.length ? `${day(new Date(dates[0]!))} to ${day(new Date(dates.at(-1)!))}` : '-'
      const jan = events.filter(e => e.startsAt.toLocaleDateString('en-US', { month: 'numeric', timeZone: 'America/New_York' }) === '1')
      const janYears = [...new Set(jan.map(e => e.startsAt.toLocaleDateString('en-US', { year: 'numeric', timeZone: 'America/New_York' })))].join('/')
      console.log(`\n## ${scraper.config.id}: ${events.length} events, ${range}, January in ${janYears || '-'}, kept ${kept}, moved ${moved.length}, dropped ${dropped.length}, errors ${result.errors.length} (${Math.round((Date.now() - started) / 1000)}s)`)
      for (const m of moved) console.log(`  moved   ${m}`)
      for (const d of dropped) console.log(`  dropped ${d}`)
      for (const err of result.errors.slice(0, 3)) console.log(`  error   ${String(err).slice(0, 160)}`)
    } catch (err) {
      console.log(`\n## ${scraper.config.id}: FAILED ${String(err).slice(0, 200)}`)
    }
  }
  process.exit(0)
}

main()
