import { describe, it, expect } from 'vitest'
import { spotifyMatchSummary } from '../spotify-match-summary'

const run = { processed: 3, autoMatched: 3, needsReview: 0, noMatch: 0, errors: 0 }

describe('the nightly Spotify message when the releases lookup is refused', () => {
  it('says how many artists are waiting for songs', () => {
    expect(spotifyMatchSummary({ ...run, songsWaiting: 4 })).toContain('4 artists are waiting for songs')
  })

  it('says nothing when none are waiting', () => {
    expect(spotifyMatchSummary({ ...run, songsWaiting: 0 })).not.toContain('waiting for songs')
  })
})

describe('whether the nightly Spotify run is worth a message', () => {
  const quiet = { processed: 0, autoMatched: 0, needsReview: 0, noMatch: 0, errors: 0 }

  it('is when artists are waiting for songs, even if nothing else happened', async () => {
    const { spotifyRunIsNews } = await import('../spotify-match-summary')
    expect(spotifyRunIsNews({ ...quiet, songsWaiting: 3 })).toBe(true)
  })

  it('is not when nothing needs a look', async () => {
    const { spotifyRunIsNews } = await import('../spotify-match-summary')
    expect(spotifyRunIsNews({ ...quiet, processed: 5, autoMatched: 5 })).toBe(false)
  })

  it.each([{ needsReview: 1 }, { errors: 1 }, { songsRepicked: 1 }, { rateLimited: true }])('is for %o', async (part) => {
    const { spotifyRunIsNews } = await import('../spotify-match-summary')
    expect(spotifyRunIsNews({ ...quiet, ...part })).toBe(true)
  })
})

describe('the nightly Spotify message about the AI check and re-checks', () => {
  const quiet = { processed: 0, autoMatched: 0, needsReview: 0, noMatch: 0, errors: 0 }

  it('says what the AI check decided for new artists', () => {
    const text = spotifyMatchSummary({ ...run, acceptedByAi: 2, rejectedByAi: 1, unsureByAi: 3 })
    expect(text).toContain('*AI check:* 2 matched, 1 not on Spotify, 3 unsure (in review)')
  })

  it('says how many matches MusicBrainz confirmed', () => {
    expect(spotifyMatchSummary({ ...run, confirmedByMusicbrainz: 2 })).toContain('*Confirmed by MusicBrainz:* 2')
  })

  it('says what re-checking existing matches found', () => {
    const text = spotifyMatchSummary({
      ...run, rechecked: 12, recheckKept: 6, recheckFlagged: 2, recheckToReview: 1, recheckAccepted: 1, recheckRejected: 1, recheckStillInReview: 1,
    })
    expect(text).toContain('*Existing matches re-checked:* 12')
    expect(text).toContain('Automatic matches: 6 confirmed, 2 flagged (unsure or judged on thin evidence, still in playlists), 1 moved to review')
    expect(text).toContain('In review: 1 now matched, 1 not on Spotify, 1 still in review')
  })

  it('says when the AI check could not be reached', () => {
    expect(spotifyMatchSummary({ ...run, aiFailures: 2 })).toContain('The AI check failed for 2 artists. They were left as they were')
    expect(spotifyMatchSummary({ ...run, aiFailures: 3, aiStopped: true })).toContain('Stopped early: the AI check kept failing')
  })

  it('leaves all of that out on a night with none of it', () => {
    expect(spotifyMatchSummary(run)).not.toMatch(/AI check|re-checked|MusicBrainz/)
  })

  it('is news when a re-check moved a match to review or flagged one, or the AI failed', async () => {
    const { spotifyRunIsNews } = await import('../spotify-match-summary')
    expect(spotifyRunIsNews({ ...quiet, recheckToReview: 1 })).toBe(true)
    expect(spotifyRunIsNews({ ...quiet, recheckFlagged: 1 })).toBe(true)
    expect(spotifyRunIsNews({ ...quiet, aiFailures: 1 })).toBe(true)
    expect(spotifyRunIsNews({ ...quiet, rechecked: 5, recheckKept: 5 })).toBe(false)
    // What the AI decided on its own is worth seeing, since nobody else looks at it
    expect(spotifyRunIsNews({ ...quiet, processed: 1, autoMatched: 1, acceptedByAi: 1 })).toBe(true)
    expect(spotifyRunIsNews({ ...quiet, processed: 1, noMatch: 1, rejectedByAi: 1 })).toBe(true)
    expect(spotifyRunIsNews({ ...quiet, rechecked: 1, recheckAccepted: 1 })).toBe(true)
    expect(spotifyRunIsNews({ ...quiet, rechecked: 1, recheckRejected: 1 })).toBe(true)
  })
})
