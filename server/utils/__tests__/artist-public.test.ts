import { describe, it, expect } from 'vitest'
import { publicArtist } from '../artist-public'

const artist = {
  id: 'a',
  name: 'Rev Tor Band',
  description: 'Berkshires jam band',
  spotifyId: 'sp',
  spotifyName: 'TOR BAND',
  spotifyMatchStatus: 'NEEDS_REVIEW',
  spotifyPopularTracks: [{ uri: 'x' }],
  spotifyGenres: ['belarusian rock'],
  musicbrainzId: 'mb',
  musicbrainzMatchStatus: 'NEEDS_REVIEW',
  musicbrainzDescription: 'Belarussian rock band',
  musicbrainzTags: ['belarus'],
  musicbrainzRelatedIds: ['other'],
}

describe('artist details shown to the public', () => {
  it('hides Spotify and MusicBrainz details from a match still in review', () => {
    expect(publicArtist(artist)).toMatchObject({
      name: 'Rev Tor Band',
      description: 'Berkshires jam band',
      spotifyId: null,
      spotifyName: null,
      spotifyPopularTracks: null,
      spotifyGenres: [],
      musicbrainzId: null,
      musicbrainzDescription: null,
      musicbrainzTags: [],
      musicbrainzRelatedIds: [],
    })
  })

  it.each(['AUTO_MATCHED', 'VERIFIED'])('keeps them for a match that is %s', (status) => {
    const approved = { ...artist, spotifyMatchStatus: status, musicbrainzMatchStatus: status }
    expect(publicArtist(approved)).toEqual(approved)
  })

  it('judges each service on its own status', () => {
    const mixed = publicArtist({ ...artist, spotifyMatchStatus: 'VERIFIED' })
    expect(mixed.spotifyId).toBe('sp')
    expect(mixed.musicbrainzDescription).toBeNull()
  })
})
