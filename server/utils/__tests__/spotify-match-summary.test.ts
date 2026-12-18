import { describe, it, expect } from 'vitest'
import { spotifyMatchSummary } from '../spotify-match-summary'

const run = { processed: 12, autoMatched: 8, needsReview: 3, noMatch: 1, errors: 0 }

describe('the Spotify matching summary for Slack', () => {
  it('lists the matching totals', () => {
    expect(spotifyMatchSummary(run)).toBe(
      '*Processed:* 12 artists\n*Auto-matched:* 8\n*Needs Review:* 3\n*No Match:* 1'
    )
  })

  it('reports songs chosen again and the requests used', () => {
    const text = spotifyMatchSummary({ ...run, songsRepicked: 60, calls: 200, budgetReached: true })
    expect(text).toContain('*Songs re-picked by artist ID:* 60')
    expect(text).toContain('*Spotify requests:* 200')
    expect(text).toContain('Stopped at the nightly request budget. The rest wait for the next run.')
  })

  it('reports artists whose re-pick found no songs of their own', () => {
    expect(spotifyMatchSummary({ ...run, songsRepicked: 60, repickedEmpty: 7 })).toContain(
      '*Songs re-picked by artist ID:* 60 (7 have no songs of their own)'
    )
  })

  it('says when the quota stopped the run', () => {
    expect(spotifyMatchSummary({ ...run, errors: 1, rateLimited: true })).toContain(
      '*Errors:* 1\nStopped early: Spotify quota reached. The rest stay queued for the next run.'
    )
  })
})
