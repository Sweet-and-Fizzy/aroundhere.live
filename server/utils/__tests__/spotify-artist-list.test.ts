import { describe, it, expect } from 'vitest'
import { spotifyArtistListWhere } from '../spotify-artist-list'

describe('which artists the admin Spotify list shows', () => {
  it('shows flagged matches in the review list alongside those in review', () => {
    expect(spotifyArtistListWhere('NEEDS_REVIEW', '')).toEqual({
      OR: [{ spotifyMatchStatus: 'NEEDS_REVIEW' }, { spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchFlagged: true }],
    })
  })

  it('filters any other tab by its status alone', () => {
    expect(spotifyArtistListWhere('AUTO_MATCHED', '')).toEqual({ spotifyMatchStatus: 'AUTO_MATCHED' })
  })

  it('narrows by name within the tab', () => {
    expect(spotifyArtistListWhere('NEEDS_REVIEW', 'omega')).toMatchObject({
      OR: expect.any(Array),
      name: { contains: 'omega', mode: 'insensitive' },
    })
  })

  it('shows everyone when no tab or name is given', () => {
    expect(spotifyArtistListWhere(undefined, '')).toEqual({})
  })
})
