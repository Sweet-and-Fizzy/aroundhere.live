/**
 * Runs AI scrapers' stored code against the live sites without saving, and
 * reports what the save step's date check would do with every event.
 *
 *   npx tsx scripts/dry-run-ai-scraper-dates.ts <scrapers.json> [slug ...]
 *
 * The JSON is an array of { slug, name, url, tz, code }.
 */
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { executeScraperCode } from '../server/services/agent/executor'
import { checkEventDate } from '../server/scrapers/utils/event-date'

const launch = chromium.launch.bind(chromium)
chromium.launch = (options = {}) => launch({ ...options, channel: 'chrome' })

const [file, ...only] = process.argv.slice(2)
const scrapers = JSON.parse(readFileSync(file!, 'utf8')) as Array<{ slug: string, url: string, tz: string, code: string }>
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

async function main() {
  const now = new Date()
  for (const s of scrapers) {
    if (only.length && !only.includes(s.slug)) continue
    const started = Date.now()
    const result = await executeScraperCode(s.code, s.url, s.tz, 180000)
    const raw = (result.data ?? []) as Array<{ title: string, startsAt: string | Date, yearGiven?: unknown }>
    // Saving expects Date objects; text dates would fail there, so say so
    const textDates = raw.filter(e => !(e.startsAt instanceof Date)).length
    const events = raw.map(e => ({ ...e, startsAt: new Date(e.startsAt) }))
    const moved: string[] = []
    const dropped: string[] = []
    let kept = 0
    for (const e of events) {
      const check = checkEventDate(e.startsAt, now, { yearGiven: e.yearGiven === true })
      if (!check.valid) dropped.push(`${day(e.startsAt)} ${String(e.title).slice(0, 40)} (${check.reason})`)
      else if (check.correctedDate) moved.push(`${day(e.startsAt)} -> ${day(check.correctedDate)} ${String(e.title).slice(0, 40)}`)
      else kept++
    }
    const dates = events.map(e => e.startsAt.getTime()).filter(t => !Number.isNaN(t)).sort((a, b) => a - b)
    const range = dates.length ? `${day(new Date(dates[0]!))} to ${day(new Date(dates.at(-1)!))}` : '-'
    console.log(`\n## ${s.slug}: ${result.success ? '' : 'FAILED '}${events.length} events, ${range}, kept ${kept}, moved ${moved.length}, dropped ${dropped.length}${textDates ? `, ${textDates} dates as text` : ''} (${Math.round((Date.now() - started) / 1000)}s)${result.success ? '' : ' ' + String(result.error).slice(0, 120)}`)
    for (const m of moved) console.log(`  moved   ${m}`)
    for (const d of dropped) console.log(`  dropped ${d}`)
  }
  process.exit(0)
}

main()
