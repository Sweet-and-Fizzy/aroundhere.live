/**
 * The scraper run starts at 4:00 and Spotify matching at 5:00. No scraper is
 * started after this long, so a city being built cannot keep adding to the
 * run. The one in progress may take five more minutes, and the review scrape
 * and classification that follow are not covered by the limit.
 */
export const SCRAPER_RUN_LIMIT_MS = 45 * 60_000

export interface RunCandidate {
  name: string
  /** Whether the venue's region is one visitors can see */
  isPublic: boolean
  lastRunAt: Date | null
}

/**
 * The scrapers the nightly run starts: those switched on. A switched-off one
 * can still be run by hand from the admin pages, to try it before it is on.
 */
export function onSchedule<T extends { config: { name: string; enabled: boolean } }>(scrapers: T[]): T[] {
  const on = scrapers.filter(scraper => scraper.config.enabled)
  for (const scraper of scrapers) {
    if (!scraper.config.enabled) console.log(`[Cron] Skipping ${scraper.config.name}: switched off`)
  }
  return on
}

/**
 * Public regions first. Within each group the longest since its last run goes
 * first, so whatever the time limit cut off last time is at the front next time.
 */
export function orderForRun<T extends RunCandidate>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) =>
    Number(b.isPublic) - Number(a.isPublic)
    || (a.lastRunAt?.getTime() ?? 0) - (b.lastRunAt?.getTime() ?? 0)
  )
}

/**
 * Run the jobs in the order given until the time limit, and return those never
 * started. Jobs handle their own failures; one that still throws ends the run,
 * so the cron monitor reports it.
 */
export async function runWithinLimit<T extends RunCandidate>(
  jobs: T[],
  run: (job: T) => Promise<void>,
  opts: { startedAt: number; limitMs?: number; now?: () => number }
): Promise<T[]> {
  const limitMs = opts.limitMs ?? SCRAPER_RUN_LIMIT_MS
  const now = opts.now ?? Date.now
  const skipped: T[] = []
  for (const job of jobs) {
    if (now() - opts.startedAt >= limitMs) {
      skipped.push(job)
      continue
    }
    await run(job)
  }
  return skipped
}
