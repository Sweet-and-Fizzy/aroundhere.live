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
  acceptedByAi?: number
  rejectedByAi?: number
  unsureByAi?: number
  confirmedByMusicbrainz?: number
  aiFailures?: number
  aiStopped?: boolean
  rechecked?: number
  recheckKept?: number
  recheckFlagged?: number
  recheckToReview?: number
  recheckAccepted?: number
  recheckRejected?: number
  recheckStillInReview?: number
}

/** Whether a run has something a person should see: work to review, a problem, or songs that changed or are waiting. */
export function spotifyRunIsNews(run: SpotifyMatchRun): boolean {
  return run.needsReview > 0 || run.errors > 0 || !!run.songsRepicked || !!run.songsWaiting || !!run.rateLimited
    || !!run.recheckToReview || !!run.recheckFlagged || !!run.aiFailures
    // What the AI decided on its own, since nobody else looks at those
    || !!run.acceptedByAi || !!run.rejectedByAi || !!run.recheckAccepted || !!run.recheckRejected
}

/** The lines of the nightly Spotify matching message */
export function spotifyMatchSummary(run: SpotifyMatchRun): string {
  return [
    `*Processed:* ${run.processed} artists`,
    `*Auto-matched:* ${run.autoMatched}`,
    `*Needs Review:* ${run.needsReview}`,
    `*No Match:* ${run.noMatch}`,
    run.acceptedByAi || run.rejectedByAi || run.unsureByAi
      ? `*AI check:* ${run.acceptedByAi ?? 0} matched, ${run.rejectedByAi ?? 0} not on Spotify, ${run.unsureByAi ?? 0} unsure (in review)`
      : null,
    run.confirmedByMusicbrainz ? `*Confirmed by MusicBrainz:* ${run.confirmedByMusicbrainz}` : null,
    run.rechecked
      ? [
          `*Existing matches re-checked:* ${run.rechecked}`,
          `  Automatic matches: ${run.recheckKept ?? 0} confirmed, ${run.recheckFlagged ?? 0} flagged (unsure or judged on thin evidence, still in playlists), ${run.recheckToReview ?? 0} moved to review`,
          `  In review: ${run.recheckAccepted ?? 0} now matched, ${run.recheckRejected ?? 0} not on Spotify, ${run.recheckStillInReview ?? 0} still in review`,
        ].join('\n')
      : null,
    run.songsRepicked
      ? `*Songs re-picked by artist ID:* ${run.songsRepicked}` +
        (run.repickedEmpty ? ` (${run.repickedEmpty} have no songs of their own)` : '')
      : null,
    run.songsWaiting
      ? `Spotify is refusing release lookups for now: ${run.songsWaiting} artists are waiting for songs and will be tried again.`
      : null,
    run.calls ? `*Spotify requests:* ${run.calls}` : null,
    run.errors > 0 ? `*Errors:* ${run.errors}` : null,
    run.aiFailures
      ? `The AI check failed for ${run.aiFailures} artist${run.aiFailures === 1 ? '' : 's'}. They were left as they were and will be tried again.`
      : null,
    run.aiStopped ? 'Stopped early: the AI check kept failing. The rest wait for the next run.' : null,
    run.rateLimited ? 'Stopped early: Spotify quota reached. The rest stay queued for the next run.' : null,
    run.budgetReached && !run.rateLimited
      ? 'Stopped at the nightly request budget. The rest wait for the next run.'
      : null,
  ].filter(Boolean).join('\n')
}
