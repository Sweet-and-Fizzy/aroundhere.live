import { describe, it, expect } from 'vitest'
import { publicArtist, publicEventArtists } from '../artist-public'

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
  website: 'https://torband.by',
  socialLinks: { instagram: 'https://instagram.com/torband' },
}
const internal = {
  spotifyMatchSource: 'ai',
  spotifyMatchNote: 'Shared name. Releases are Belarusian rock.',
  spotifyMatchCheckedAt: new Date(),
  spotifyMatchTriedAt: new Date(),
  spotifyMatchFlagged: true,
  musicbrainzName: 'TOR BAND',
  musicbrainzSpotifyId: 'sp-tor',
  musicbrainzMatchNote: 'Name is close but not the same: TOR BAND.',
  musicbrainzMatchCheckedAt: new Date(),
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
      website: null,
      socialLinks: null,
    })
  })

  it('shows the website and social links of a Spotify-only artist only once MusicBrainz is approved', () => {
    const hidden = publicArtist({ ...artist, spotifyMatchStatus: 'VERIFIED', musicbrainzMatchStatus: 'NO_MATCH' })
    expect(hidden).toMatchObject({ website: null, socialLinks: null })
  })

  it.each(['NEEDS_REVIEW', 'AUTO_MATCHED', 'VERIFIED'])('never shows the notes kept for reviewers, for a match that is %s', (status) => {
    const shown = publicArtist({ ...artist, ...internal, spotifyMatchStatus: status, musicbrainzMatchStatus: status })
    for (const field of Object.keys(internal)) expect(shown).not.toHaveProperty(field)
    expect(JSON.stringify(shown)).not.toContain('TOR BAND.')
  })

  it('treats the artists on an event the same way', () => {
    const lineup = publicEventArtists([{ order: 1, artist: { ...artist, ...internal } }])
    expect(lineup[0]).toMatchObject({ order: 1, artist: { name: 'Rev Tor Band', spotifyId: null, website: null } })
    expect(lineup[0]!.artist).not.toHaveProperty('musicbrainzMatchNote')
    expect(lineup[0]!.artist).not.toHaveProperty('spotifyMatchNote')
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

describe('the Spotify photo', () => {
  const base = { spotifyMatchStatus: 'AUTO_MATCHED', musicbrainzMatchStatus: 'NO_MATCH', spotifyId: 'x', spotifyPhotoUrl: 'u', spotifyPhotoFor: 'x' }

  it('shows the photo of the current approved match', () => {
    expect(publicArtist(base).spotifyPhotoUrl).toBe('u')
    expect(publicArtist({ ...base, spotifyMatchStatus: 'VERIFIED' }).spotifyPhotoUrl).toBe('u')
  })

  it('hides a photo fetched for an earlier match', () => {
    expect(publicArtist({ ...base, spotifyPhotoFor: 'old' }).spotifyPhotoUrl).toBeNull()
    expect(publicArtist({ ...base, spotifyPhotoFor: null }).spotifyPhotoUrl).toBeNull()
  })

  it('hides the photo of a match that is not approved', () => {
    expect(publicArtist({ ...base, spotifyMatchStatus: 'NEEDS_REVIEW' }).spotifyPhotoUrl).toBeNull()
  })
  it('never shows which Spotify artist the photo belongs to, or when it was looked up', () => {
    const shown = publicArtist({ ...base, spotifyMatchStatus: 'NEEDS_REVIEW', spotifyPhotoFetchedAt: new Date() })
    expect(shown).not.toHaveProperty('spotifyPhotoFor')
    expect(shown).not.toHaveProperty('spotifyPhotoFetchedAt')
  })
})
