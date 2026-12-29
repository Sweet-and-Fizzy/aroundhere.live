import { describe, expect, it } from 'vitest'
import { noPlaylistYet } from '../mainPlaylist'

describe('noPlaylistYet', () => {
  const boston = { id: 'b', name: 'Boston', slug: 'boston' }
  const main = { regionId: null }

  it('tells someone in a left-out area that the main playlist is for other areas', () => {
    expect(noPlaylistYet(boston, main)).toBe('There\'s no playlist for Boston yet. This one covers our other areas.')
  })

  it('says nothing once the area has its own, or when the main one covers it', () => {
    expect(noPlaylistYet(boston, { regionId: 'b' })).toBeUndefined()
    expect(noPlaylistYet({ id: 'h', name: 'the Hartford area', slug: 'in-the-hartford-area' }, main)).toBeUndefined()
    expect(noPlaylistYet(null, main)).toBeUndefined()
    expect(noPlaylistYet(boston, null)).toBeUndefined()
  })
})
