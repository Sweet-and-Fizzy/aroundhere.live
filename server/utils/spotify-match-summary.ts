export interface SpotifyMatchRun {
  processed: number
  autoMatched: number
  needsReview: number
  noMatch: number
  errors: number
  rateLimited?: boolean
  songsRepicked?: number
  repickedEmpty?: number
  calls?: number
  budgetReached?: boolean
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
    run.calls ? `*Spotify requests:* ${run.calls}` : null,
    run.errors > 0 ? `*Errors:* ${run.errors}` : null,
    run.rateLimited ? 'Stopped early: Spotify quota reached. The rest stay queued for the next run.' : null,
    run.budgetReached && !run.rateLimited
      ? 'Stopped at the nightly request budget. The rest wait for the next run.'
      : null,
  ].filter(Boolean).join('\n')
}
