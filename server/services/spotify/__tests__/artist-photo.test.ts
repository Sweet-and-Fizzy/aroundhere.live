import { describe, it, expect } from 'vitest'
import { pickArtistPhoto, PHOTO_FIELDS_CLEARED } from '../artist-photo'

describe('pickArtistPhoto', () => {
  it('picks the smallest image at least 600 wide', () => {
    expect(pickArtistPhoto([
      { url: 'a', width: 1000, height: 1000 },
      { url: 'b', width: 640, height: 640 },
      { url: 'c', width: 160, height: 160 },
    ])).toBe('b')
  })

  it('falls back to the largest when none reach 600', () => {
    expect(pickArtistPhoto([{ url: 'c', width: 160, height: 160 }, { url: 'd', width: 320, height: 320 }])).toBe('d')
  })

  it('returns null for no images', () => {
    expect(pickArtistPhoto([])).toBeNull()
    expect(pickArtistPhoto(undefined)).toBeNull()
    expect(pickArtistPhoto(null)).toBeNull()
  })

  it('ignores images without an address', () => {
    expect(pickArtistPhoto([{ url: '', width: 640, height: 640 }])).toBeNull()
  })
})

describe('PHOTO_FIELDS_CLEARED', () => {
  it('clears all three photo fields', () => {
    expect(PHOTO_FIELDS_CLEARED).toEqual({ spotifyPhotoUrl: null, spotifyPhotoFor: null, spotifyPhotoFetchedAt: null })
  })
})
