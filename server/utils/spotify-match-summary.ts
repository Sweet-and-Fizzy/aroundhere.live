export interface SpotifyMatchRun {
  processed: number
  autoMatched: number
  needsReview: number
  noMatch: number
  errors: number
  rateLimited?: boolean
  songsRepicked?: number
  repickedEmpty?: number
  songsWaiting?: number
  calls?: number
  budgetReached?: boolean
}

/** Whether a run has something a person should see: work to review, a problem, or songs that changed or are waiting. */
export function spotifyRunIsNews(run: SpotifyMatchRun): boolean {
  return run.needsReview > 0 || run.errors > 0 || !!run.songsRepicked || !!run.songsWaiting || !!run.rateLimited
}

/** The lines of the nightly Spotify matching message */
export function spotifyMatchSummary(run: SpotifyMatchRun): string {
  return [
    `*Processed:* ${run.processed} artists`,
    `*Auto-matched:* ${run.autoMatched}`,
    `*Needs Review:* ${run.needsReview}`,
    `*No Match:* ${run.noMatch}`,
    run.songsRepicked
      ? `*Songs re-picked by artist ID:* ${run.songsRepicked}` +
        (run.repickedEmpty ? ` (${run.repickedEmpty} have no songs of their own)` : '')
      : null,
    run.songsWaiting
      ? `Spotify is refusing release lookups for now: ${run.songsWaiting} artists are waiting for songs and will be tried again.`
      : null,
    run.calls ? `*Spotify requests:* ${run.calls}` : null,
    run.errors > 0 ? `*Errors:* ${run.errors}` : null,
    run.rateLimited ? 'Stopped early: Spotify quota reached. The rest stay queued for the next run.' : null,
    run.budgetReached && !run.rateLimited
      ? 'Stopped at the nightly request budget. The rest wait for the next run.'
      : null,
  ].filter(Boolean).join('\n')
}
