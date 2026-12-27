import { describe, it, expect } from 'vitest'
import { spotifyMatchToCarry } from '../merge-spotify-match'

describe('carrying a Spotify match from one artist to another in a merge', () => {
  const source = {
    spotifyId: 'sp', spotifyName: 'Omega', spotifyMatchConfidence: 1, spotifyMatchStatus: 'AUTO_MATCHED' as const,
    spotifyPopularTracks: [{ uri: 'song' }], spotifyTracksUpdatedAt: new Date(0), spotifyTracksById: true,
    spotifyMatchSource: 'ai', spotifyMatchNote: 'Releases are ska.', spotifyMatchCheckedAt: null, spotifyMatchFlagged: true,
  }

  it('takes who decided, why, when and the flag along with the match', () => {
    expect(spotifyMatchToCarry(source)).toMatchObject({
      spotifyId: 'sp', spotifyMatchStatus: 'AUTO_MATCHED',
      spotifyMatchSource: 'ai', spotifyMatchNote: 'Releases are ska.', spotifyMatchCheckedAt: null, spotifyMatchFlagged: true,
    })
  })

  it('leaves the survivor no photo of its old match; the nightly step fetches the carried one', () => {
    expect(spotifyMatchToCarry(source)).toMatchObject({ spotifyPhotoUrl: null, spotifyPhotoFor: null, spotifyPhotoFetchedAt: null })
  })

  it('leaves the target’s songs alone when the source has none stored', () => {
    expect(spotifyMatchToCarry({ ...source, spotifyPopularTracks: null }).spotifyPopularTracks).toBeUndefined()
  })
})
