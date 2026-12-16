import { describe, it, expect, vi, beforeEach } from 'vitest'

interface Artist {
  id: string
  name: string
  hasMusicEvent: boolean
  hasUpcomingMusicEvent: boolean
}
interface Where {
  id?: { notIn: string[] }
  eventArtists: { some: { event: { isMusic: boolean; startsAt?: unknown } } }
}

let artists: Artist[] = []
const matchArtist = vi.fn(async (_name: string) => null)

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    artist: {
      findMany: async ({ where, take }: { where: Where; take: number }) => {
        const event = where.eventArtists.some.event
        return artists
          .filter(a => (event.startsAt ? a.hasUpcomingMusicEvent : a.hasMusicEvent))
          .filter(a => event.isMusic && !where.id?.notIn.includes(a.id))
          .slice(0, take)
      },
      update: vi.fn(async () => ({})),
    },
  },
}))
vi.mock('../index', () => ({ spotifyService: { isConfigured: () => true, matchArtist } }))

const { matchPendingArtists } = await import('../artist-matcher')

const artist = (name: string, hasMusicEvent: boolean, hasUpcomingMusicEvent = false): Artist => ({
  id: name,
  name,
  hasMusicEvent,
  hasUpcomingMusicEvent,
})

describe('matching pending artists on Spotify', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
  })

  it('matches artists playing soon before the backlog', async () => {
    artists = [artist('Old One', true), artist('Old Two', true), artist('Playing Friday', true, true)]
    const { results } = await matchPendingArtists(2)
    expect(results.map(r => r.artistName)).toEqual(['Playing Friday', 'Old One'])
  })

  it('leaves out people who only appear at non-music events', async () => {
    artists = [artist('Paula Poundstone', false), artist('Zyn', true)]
    const { results } = await matchPendingArtists(10)
    expect(results.map(r => r.artistName)).toEqual(['Zyn'])
  })
})
