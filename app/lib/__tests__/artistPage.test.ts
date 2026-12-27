import { describe, it, expect } from 'vitest'
import { artistFacts, artistLinks, elsewhereLine, showsHeading, splitShowsByArea } from '../artistPage'

const show = (id: string, region?: { id: string; name: string } | null, venue = true) =>
  ({ id, venue: venue ? { region } : null })

describe('the shows heading', () => {
  it('counts the shows around the area', () => {
    expect(showsHeading(3, 'Pioneer Valley')).toBe('3 shows coming up around Pioneer Valley')
    expect(showsHeading(1, 'Pioneer Valley')).toBe('1 show coming up around Pioneer Valley')
    expect(showsHeading(0, 'Pioneer Valley')).toBe('No shows coming up around Pioneer Valley')
  })

  it('names no area when the visitor has none', () => {
    expect(showsHeading(2, null)).toBe('2 shows coming up')
    expect(showsHeading(0, null)).toBe('No shows coming up')
  })
})

describe('the line for shows in other areas', () => {
  it('counts them', () => {
    expect(elsewhereLine(1)).toBe('1 more show in other areas')
    expect(elsewhereLine(2)).toBe('2 more shows in other areas')
  })
})

describe('splitting shows by area', () => {
  const pv = { id: 'pv', name: 'Pioneer Valley' }
  const nh = { id: 'nh', name: 'New Haven' }
  const bos = { id: 'bos', name: 'Boston' }

  it('keeps the area’s shows and sets the others apart, naming their areas in order', () => {
    const { near, elsewhere, elsewhereAreas } = splitShowsByArea(
      [show('1', pv), show('2', nh), show('3', pv), show('4', bos), show('5', nh)], 'pv')
    expect(near.map(s => s.id)).toEqual(['1', '3'])
    expect(elsewhere.map(s => s.id)).toEqual(['2', '4', '5'])
    expect(elsewhereAreas).toEqual(['New Haven', 'Boston'])
  })

  it('keeps shows with no venue or no area with the area’s shows', () => {
    const { near, elsewhere } = splitShowsByArea([show('1', null), show('2', undefined, false)], 'pv')
    expect(near).toHaveLength(2)
    expect(elsewhere).toHaveLength(0)
  })

  it('keeps every show together when the visitor has no area', () => {
    const { near, elsewhere, elsewhereAreas } = splitShowsByArea([show('1', pv), show('2', nh)], null)
    expect(near).toHaveLength(2)
    expect(elsewhere).toHaveLength(0)
    expect(elsewhereAreas).toEqual([])
  })
})

describe('the fact line', () => {
  it('joins up to five genres, without repeats, starting with a capital', () => {
    expect(artistFacts(['Indie', 'folk', 'indie', 'dream pop', 'Jazz', 'Blues', 'Funk'])).toBe('Indie, folk, dream pop, Jazz, Blues')
    expect(artistFacts(['belarusian rock'])).toBe('Belarusian rock')
  })

  it('is empty without genres', () => {
    expect(artistFacts([])).toBe('')
    expect(artistFacts(['', ' '])).toBe('')
  })
})

describe('the artist’s links', () => {
  it('lists Spotify, then the social links in a fixed order, then the website', () => {
    expect(artistLinks({
      spotifyId: 'sp1',
      website: 'https://band.example',
      socialLinks: { instagram: 'https://instagram.com/band', bandcamp: 'https://band.bandcamp.com' },
    })).toEqual([
      { label: 'Spotify', url: 'https://open.spotify.com/artist/sp1' },
      { label: 'Bandcamp', url: 'https://band.bandcamp.com' },
      { label: 'Instagram', url: 'https://instagram.com/band' },
      { label: 'Website', url: 'https://band.example' },
    ])
  })

  it('drops empty, unknown and unsafe links', () => {
    expect(artistLinks({
      spotifyId: null,
      website: 'javascript:alert(1)',
      socialLinks: { instagram: '', myspace: 'https://myspace.com/band', facebook: 'ftp://x', youtube: 'http://youtube.com/band' },
    })).toEqual([{ label: 'YouTube', url: 'http://youtube.com/band' }])
    expect(artistLinks({ spotifyId: null, website: null, socialLinks: null })).toEqual([])
  })
})
