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
