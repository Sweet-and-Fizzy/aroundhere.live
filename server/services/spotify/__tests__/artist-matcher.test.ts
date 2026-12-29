import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SpotifyRateLimitError, SpotifyReleasesUnavailableError } from '../types'

interface Artist {
  id: string
  name: string
  hasMusicEvent: boolean
  hasUpcomingMusicEvent: boolean
  /** Every event is in a region visitors cannot see yet */
  hiddenOnly?: boolean
  /** The day of the month of the first show */
  plays?: number
  tried?: boolean
}
interface Matched {
  id: string
  name: string
  spotifyId: string
  spotifyName: string
  inPlaylist: boolean
  playingSoon: boolean
}
interface Unchecked {
  id: string
  name: string
  spotifyId: string
  spotifyName: string | null
  spotifyMatchStatus: 'AUTO_MATCHED' | 'NEEDS_REVIEW'
  playingSoon: boolean
}
interface Where {
  spotifyMatchCheckedAt?: null
  spotifyMatchStatus?: unknown
  AND?: unknown
  id?: { notIn: string[] }
  spotifyTracksById?: boolean
  spotifyPlaylistTracks?: unknown
  OR?: unknown
  eventArtists?: { some: { event: { isMusic: boolean; startsAt?: unknown; region?: { isPublic: boolean } } } }
}

let artists: Artist[] = []
let matched: Matched[] = []
let unchecked: Unchecked[] = []
let guardRejects = false
type Select = { eventArtists?: { where: { event: unknown } } }
let queries: { where: Where; orderBy?: unknown; select?: Select }[] = []
const unusable = () => Object.assign(new AiCheckError('cut off'), { unusable: true })
let calls = 0
let events: { title: string; description: string | null }[] = []
const matchArtist = vi.fn<(name: string) => Promise<unknown>>(async () => null)
const getPopularTracks = vi.fn<() => Promise<unknown[]>>(async () => [])
const update = vi.fn<(args: {
  where: { id: string; spotifyMatchStatus?: string; spotifyMatchCheckedAt?: null }
  data: {
    spotifyMatchStatus?: string
    spotifyId?: string | null
    spotifyMatchSource?: string | null
    spotifyMatchNote?: string | null
    spotifyMatchCheckedAt?: Date | null
    spotifyMatchTriedAt?: Date | null
    spotifyMatchFlagged?: boolean
    spotifyTracksById?: boolean
    spotifyPopularTracks?: unknown
    spotifyTracksUpdatedAt?: Date | null
    spotifyPhotoUrl?: string | null
    spotifyPhotoFor?: string | null
    spotifyPhotoFetchedAt?: Date | null
  }
}) => Promise<unknown>>(async () => ({}))
const sameName = async (name: string) => ({ artist: { id: 'sp', name }, confidence: 1 })

type Decision =
  | { outcome: 'accept'; candidate: { id: string; name: string; confidence: number }; source: string; note: string }
  | { outcome: 'unsure'; candidate: { id: string; name: string; confidence: number }; note: string; byAi: boolean; considered: string[] }
  | { outcome: 'none'; candidate: { id: string; name: string; confidence: number } | null; note: string; byAi: boolean; considered: string[]; incomplete: string[] }
/** By default a decision follows the name match the older tests set up */
const byName = async (artist: { name: string }): Promise<Decision> => {
  const match = await matchArtist(artist.name) as { artist: { id: string; name: string }; confidence: number } | null
  if (!match) return { outcome: 'none', candidate: null, note: 'Nobody by that name.', byAi: false, considered: [], incomplete: [] }
  const candidate = { ...match.artist, confidence: match.confidence }
  return match.confidence >= 0.9
    ? { outcome: 'accept', candidate, source: 'name', note: 'Same name.' }
    : { outcome: 'unsure', candidate, note: 'Name is close.', byAi: false, considered: [candidate.id] }
}
const decide = vi.fn<(artist: { id: string; name: string }, budget: { remaining: number }) => Promise<Decision>>(byName)
class AiCheckError extends Error {
  unusable = false
}
vi.mock('../../artist-match/spotify-decision', () => ({
  AiCheckError,
  decideSpotifyMatch: (artist: { id: string; name: string }, budget: { remaining: number }) => (calls++, decide(artist, budget)),
}))
const cand = (id: string, name = 'Omega') => ({ id, name, confidence: 1 })
const acceptByAi = (id: string): Decision => ({ outcome: 'accept', candidate: cand(id), source: 'ai', note: 'Shared name. Releases are ska.' })
const unsureByAi = (id: string, considered = [id, 'another']): Decision => ({ outcome: 'unsure', candidate: cand(id), note: 'Shared name. Could be either.', byAi: true, considered })
const noneByAi = (id: string): Decision => ({ outcome: 'none', candidate: cand(id), note: 'Shared name. All reggaeton.', byAi: true, considered: [id], incomplete: [] })

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    artist: {
      findMany: async ({ where, take, orderBy, select }: { where: Where; take: number; orderBy?: unknown; select?: Select }) => {
        queries.push({ where, orderBy, select })
        if (where.OR) return matched.slice(0, take)
        if (where.spotifyMatchCheckedAt === null) {
          return unchecked
            .filter(a => (where.eventArtists ? a.playingSoon : true))
            .filter(a => !where.id?.notIn.includes(a.id))
            .slice(0, take)
        }
        if (where.spotifyTracksById === false) {
          return matched
            .filter(a => (where.spotifyPlaylistTracks ? a.inPlaylist : a.playingSoon))
            .filter(a => !where.id?.notIn.includes(a.id))
            .slice(0, take)
        }
        const event = where.eventArtists!.some.event
        return artists
          .filter(a => (event.startsAt ? a.hasUpcomingMusicEvent : a.hasMusicEvent))
          .filter(a => (event.region?.isPublic ? !a.hiddenOnly : true))
          .filter(a => event.isMusic && !where.id?.notIn.includes(a.id))
          .slice(0, take)
          .map(a => ({ ...a, spotifyMatchTriedAt: a.tried ? new Date(2026, 0, 1) : null, eventArtists: [{ event: { startsAt: new Date(2027, 0, a.plays ?? 1) } }] }))
      },
      update,
      updateMany: async (args: Parameters<typeof update>[0]) => (update(args), { count: guardRejects ? 0 : 1 }),
      findUnique: async () => ({ id: 'omega', name: 'Omega' }),
    },
    event: { findMany: async () => events },
  },
}))
vi.mock('../index', () => ({
  spotifyService: {
    isConfigured: () => true,
    getArtistById: async (id: string) => ({ id, name: 'Omega', images: [{ url: 'big', width: 1000, height: 1000 }, { url: 'right', width: 640, height: 640 }] }),
    getPopularTracks: (...args: unknown[]) => (calls++, getPopularTracks(...(args as []))),
    get callCount() {
      return calls
    },
  },
}))

const { matchPendingArtists, refreshPopularTracks, manuallyMatchArtist, markArtistNoMatch, resetArtistMatch } = await import('../artist-matcher')

const approved = (name: string, inPlaylist: boolean, playingSoon = true): Matched => ({
  id: name,
  name,
  spotifyId: `sp-${name}`,
  spotifyName: name,
  inPlaylist,
  playingSoon,
})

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
    matchArtist.mockImplementation(async () => null)
    getPopularTracks.mockImplementation(async () => [])
    decide.mockImplementation(byName)
    events = []
    matched = []
    unchecked = []
  })

  it('matches artists playing soon before the backlog', async () => {
    artists = [artist('Old One', true), artist('Old Two', true), artist('Playing Friday', true, true)]
    const { results } = await matchPendingArtists(2)
    expect(results.map(r => r.artistName)).toEqual(['Playing Friday', 'Old One'])
  })

  it('matches the artist with the soonest show first, however long the others have waited', async () => {
    artists = [{ ...artist('Added First', true, true), plays: 20 }, { ...artist('Added Second', true, true), plays: 9 }, { ...artist('Added Last', true, true), plays: 2 }]
    const { results } = await matchPendingArtists(2)
    expect(results.map(r => r.artistName)).toEqual(['Added Last', 'Added Second'])
  })

  it('leaves an artist tried before behind the others, however soon the show', async () => {
    artists = [{ ...artist('Tried', true, true), plays: 1, tried: true }, { ...artist('New', true, true), plays: 20 }]
    const { results } = await matchPendingArtists(1)
    expect(results.map(r => r.artistName)).toEqual(['New'])
  })

  it('goes by shows still to come and not cancelled, not by past ones', async () => {
    queries = []
    await matchPendingArtists(10)
    const soonest = queries.filter(q => q.select?.eventArtists)
    expect(soonest).toHaveLength(2)
    for (const { where, select } of soonest) {
      expect(select!.eventArtists!.where.event).toEqual(where.eventArtists!.some.event)
      expect(where.eventArtists!.some.event).toMatchObject({ isMusic: true, isCancelled: false, startsAt: { gte: expect.any(Date) } })
    }
  })

  it('matches artists playing soon in public regions before those only in a hidden one', async () => {
    const inHiddenCity = (name: string): Artist => ({ ...artist(name, true, true), hiddenOnly: true })
    artists = [inHiddenCity('Brooklyn One'), inHiddenCity('Brooklyn Two'), artist('Playing Northampton', true, true)]
    const { results } = await matchPendingArtists(2)
    expect(results.map(r => r.artistName)).toEqual(['Playing Northampton', 'Brooklyn One'])
  })

  it('takes upcoming shows in a hidden region before the backlog', async () => {
    artists = [artist('Old One', true), { ...artist('Brooklyn One', true, true), hiddenOnly: true }, artist('Playing Northampton', true, true)]
    const { results } = await matchPendingArtists(3)
    expect(results.map(r => r.artistName)).toEqual(['Playing Northampton', 'Brooklyn One', 'Old One'])
  })

  it('starts each artist once, and no more than the limit', async () => {
    artists = [{ ...artist('Brooklyn One', true, true), hiddenOnly: true }, artist('Old One', true), artist('Old Two', true), artist('Playing Northampton', true, true)]
    const { results } = await matchPendingArtists(3)
    expect(results.map(r => r.artistName)).toEqual(['Playing Northampton', 'Brooklyn One', 'Old One'])
  })

  it('leaves out people who only appear at non-music events', async () => {
    artists = [artist('Paula Poundstone', false), artist('Zyn', true)]
    const { results } = await matchPendingArtists(10)
    expect(results.map(r => r.artistName)).toEqual(['Zyn'])
  })

  it('stops at the first rate limit and leaves the rest pending', async () => {
    artists = [artist('One', true), artist('Two', true), artist('Three', true)]
    matchArtist.mockImplementationOnce(async () => null).mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await matchPendingArtists(10)
    expect(decide).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ noMatch: 1, errors: 1, rateLimited: true })
  })

  it('keeps going after any other error', async () => {
    artists = [artist('One', true), artist('Two', true)]
    matchArtist.mockRejectedValueOnce(new Error('timeout'))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ noMatch: 1, errors: 1, rateLimited: false })
  })

  it('leaves an artist pending when the limit is reached while fetching tracks', async () => {
    artists = [artist('One', true), artist('Two', true)]
    matchArtist.mockImplementation(sameName)
    getPopularTracks.mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await matchPendingArtists(10)
    expect(update).not.toHaveBeenCalled()
    expect(result).toMatchObject({ autoMatched: 0, errors: 1, rateLimited: true })
  })

  it('clears the old songs when a new match is saved without its songs', async () => {
    artists = [artist('One', true)]
    matchArtist.mockImplementation(sameName)
    getPopularTracks.mockRejectedValue(new Error('timeout'))
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0].data).toMatchObject({
      spotifyPopularTracks: [],
      spotifyTracksUpdatedAt: null,
      spotifyTracksById: false,
    })
  })

  it('saves a new match with the songs found so far when the releases lookup is refused', async () => {
    artists = [artist('Katie Porter', true, true)]
    matchArtist.mockImplementation(sameName)
    getPopularTracks.mockRejectedValue(new SpotifyReleasesUnavailableError([{ trackId: 't', name: 'Timebending', uri: 'own-song', durationMs: 1 }]))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ autoMatched: 1, songsWaiting: 1, errors: 0, rateLimited: false })
    // Not marked complete, so the nightly re-pick fills the rest in
    expect(update.mock.calls[0]![0].data).toMatchObject({
      spotifyMatchStatus: 'AUTO_MATCHED',
      spotifyPopularTracks: [{ uri: 'own-song' }],
      spotifyTracksById: false,
      spotifyTracksUpdatedAt: null,
    })
  })
})

describe('re-picking songs that were chosen by name', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    matchArtist.mockImplementation(async () => null)
    getPopularTracks.mockImplementation(async () => [{ uri: 'own-song' }])
    artists = []
    matched = []
    events = []
  })

  const repicked = () => getPopularTracks.mock.calls.map(call => (call as unknown[])[2])

  it('starts with artists whose songs are in a playlist now', async () => {
    matched = [approved('Playing In March', false), approved('In Playlist', true)]
    const result = await matchPendingArtists(10)
    expect(repicked()).toEqual(['In Playlist', 'Playing In March'])
    expect(result.songsRepicked).toBe(2)
  })

  it('counts artists left with no songs of their own', async () => {
    matched = [approved('Has Songs', true), approved('Only Shared A Name', true)]
    getPopularTracks.mockImplementationOnce(async () => [{ uri: 'own-song' }]).mockImplementationOnce(async () => [])
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ songsRepicked: 2, repickedEmpty: 1 })
  })

  it('records that the new songs were chosen by artist ID', async () => {
    matched = [approved('Katie Porter', true)]
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0]).toMatchObject({
      where: { id: 'Katie Porter' },
      data: { spotifyPopularTracks: [{ uri: 'own-song' }], spotifyTracksById: true },
    })
  })

  it('comes after new artists playing soon and before the backlog', async () => {
    artists = [artist('Backlog', true), artist('New And Playing Friday', true, true)]
    matched = [approved('In Playlist', true)]
    const order: string[] = []
    matchArtist.mockImplementation(async (name) => (order.push(`match ${name}`), null))
    getPopularTracks.mockImplementation(async (...args: unknown[]) => (order.push(`songs ${args[2]}`), []))
    await matchPendingArtists(10)
    expect(order).toEqual(['match New And Playing Friday', 'songs In Playlist', 'match Backlog'])
  })

  it('carries on past artists whose songs need the refused releases lookup', async () => {
    matched = [approved('Needs Releases', true), approved('Search Is Enough', true)]
    getPopularTracks
      .mockRejectedValueOnce(new SpotifyReleasesUnavailableError([]))
      .mockImplementationOnce(async () => [{ uri: 'own-song' }])
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ songsRepicked: 1, songsWaiting: 1, errors: 0, rateLimited: false })
  })

  it('dates the attempt for a waiting artist without touching its songs, so it goes to the back of the queue', async () => {
    matched = [approved('Needs Releases', true)]
    getPopularTracks.mockRejectedValueOnce(new SpotifyReleasesUnavailableError([]))
    await matchPendingArtists(10)
    expect(update).toHaveBeenCalledTimes(1)
    const { data } = update.mock.calls[0]![0]
    expect(data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
    expect(data).not.toHaveProperty('spotifyPopularTracks')
    expect(data).not.toHaveProperty('spotifyTracksById')
  })

  it('keeps the songs found so far, and leaves the artist queued for the rest', async () => {
    matched = [approved('Half Found', true)]
    getPopularTracks.mockRejectedValueOnce(new SpotifyReleasesUnavailableError([{ trackId: 't', name: 'One', uri: 'own-song', durationMs: 1 }]))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ songsRepicked: 0, songsWaiting: 1 })
    const { data } = update.mock.calls[0]![0]
    expect(data).toMatchObject({ spotifyPopularTracks: [{ uri: 'own-song' }], spotifyTracksById: false })
    expect(data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
  })

  it('leaves the stored songs alone when Spotify fails, and carries on', async () => {
    matched = [approved('Fails', true), approved('Works', true)]
    getPopularTracks.mockRejectedValueOnce(new Error('timeout'))
    const result = await matchPendingArtists(10)
    const [failed, worked] = update.mock.calls.map(call => call[0])
    expect(failed!.where.id).toBe('Fails')
    expect(failed!.data).not.toHaveProperty('spotifyPopularTracks')
    expect(failed!.data).not.toHaveProperty('spotifyTracksById')
    expect(worked!.where.id).toBe('Works')
    expect(result).toMatchObject({ songsRepicked: 1, errors: 1, rateLimited: false })
  })

  it('notes the failed attempt, so an artist that keeps failing goes to the back of the queue', async () => {
    matched = [approved('Deleted On Spotify', true)]
    getPopularTracks.mockRejectedValueOnce(new Error('404'))
    await matchPendingArtists(10)
    expect(update.mock.calls[0]![0].data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
  })

  it('does not report the budget as reached when nothing was left to do', async () => {
    matched = [approved('One', true), approved('Two', true)]
    const result = await matchPendingArtists(10, 2)
    expect(result).toMatchObject({ songsRepicked: 2, calls: 2, budgetReached: false })
  })

  it('stops at a rate limit without touching the backlog', async () => {
    artists = [artist('Backlog', true)]
    matched = [approved('One', true), approved('Two', true)]
    getPopularTracks.mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await matchPendingArtists(10)
    expect(getPopularTracks).toHaveBeenCalledTimes(1)
    expect(matchArtist).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(result.rateLimited).toBe(true)
  })

  it('stops starting artists once the call budget is used', async () => {
    artists = [artist('Backlog', true)]
    matched = [approved('One', true), approved('Two', true), approved('Three', true)]
    const result = await matchPendingArtists(10, 2)
    expect(repicked()).toEqual(['One', 'Two'])
    expect(matchArtist).not.toHaveBeenCalled()
    expect(result).toMatchObject({ songsRepicked: 2, calls: 2, budgetReached: true })
  })
})

describe('what a new artist’s decision saves', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    getPopularTracks.mockImplementation(async () => [{ uri: 'own-song' }])
    artists = [artist('Omega', true, true)]
    matched = []
    unchecked = []
  })
  const saved = () => update.mock.calls[0]![0].data

  it('accepts the AI’s pick, with who decided and why', async () => {
    decide.mockResolvedValue(acceptByAi('ska-omega'))
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({
      spotifyMatchStatus: 'AUTO_MATCHED',
      spotifyId: 'ska-omega',
      spotifyMatchSource: 'ai',
      spotifyMatchNote: 'Shared name. Releases are ska.',
      spotifyMatchFlagged: false,
      spotifyPopularTracks: [{ uri: 'own-song' }],
    })
    expect(saved().spotifyMatchCheckedAt).toBeInstanceOf(Date)
    expect(result).toMatchObject({ autoMatched: 1, acceptedByAi: 1 })
  })

  it('clears the photo of any earlier match when it accepts one, so the nightly step fetches the new one', async () => {
    decide.mockResolvedValue(acceptByAi('ska-omega'))
    await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyPhotoUrl: null, spotifyPhotoFor: null, spotifyPhotoFetchedAt: null })
  })

  it('clears the photo when it finds nobody', async () => {
    decide.mockResolvedValue(noneByAi('reggaeton'))
    await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyPhotoUrl: null, spotifyPhotoFor: null, spotifyPhotoFetchedAt: null })
  })

  it('marks an artist the AI found nobody for as no match, keeping the reason and no Spotify artist', async () => {
    decide.mockResolvedValue(noneByAi('reggaeton'))
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'NO_MATCH', spotifyId: null, spotifyMatchNote: 'Shared name. All reggaeton.', spotifyMatchSource: 'ai' })
    expect(getPopularTracks).not.toHaveBeenCalled()
    expect(result).toMatchObject({ noMatch: 1, rejectedByAi: 1 })
  })

  it('sends an unsure answer to review with the best candidate, and fetches no songs for it', async () => {
    decide.mockResolvedValue(unsureByAi('reggaeton'))
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'NEEDS_REVIEW', spotifyId: 'reggaeton', spotifyMatchNote: 'Shared name. Could be either.' })
    expect(getPopularTracks).not.toHaveBeenCalled()
    expect(result).toMatchObject({ needsReview: 1, unsureByAi: 1 })
  })

  it('settles nothing when the AI cannot be reached, and counts it', async () => {
    decide.mockRejectedValue(new AiCheckError('overloaded'))
    const result = await matchPendingArtists(10)
    expect(update).not.toHaveBeenCalled()
    expect(result).toMatchObject({ processed: 1, aiFailures: 1, errors: 1, autoMatched: 0, needsReview: 0, noMatch: 0 })
  })

  it('stops starting artists after the AI has failed three times in a row', async () => {
    artists = ['A', 'B', 'C', 'D', 'E'].map(n => artist(n, true, true))
    decide.mockRejectedValue(new AiCheckError('overloaded'))
    const result = await matchPendingArtists(10)
    expect(decide).toHaveBeenCalledTimes(3)
    expect(result).toMatchObject({ aiFailures: 3, aiStopped: true })
  })

  it('still re-picks songs when the AI is down, since that needs no AI', async () => {
    artists = ['A', 'B', 'C'].map(n => artist(n, true, true))
    matched = [approved('Repick', true)]
    unchecked = [{ id: 'U', name: 'U', spotifyId: 'sp-U', spotifyName: 'U', spotifyMatchStatus: 'AUTO_MATCHED', playingSoon: true }]
    decide.mockRejectedValue(new AiCheckError('overloaded'))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ aiStopped: true, songsRepicked: 1, rechecked: 0 })
    expect(decide).toHaveBeenCalledTimes(3)
  }, 20_000)

  it('writes only to an artist still pending, and does not count one a person settled meanwhile', async () => {
    decide.mockResolvedValue(noneByAi('reggaeton'))
    guardRejects = true
    const result = await matchPendingArtists(10)
    guardRejects = false
    expect(update.mock.calls[0]![0].where).toEqual({ id: 'Omega', spotifyMatchStatus: 'PENDING' })
    expect(result).toMatchObject({ processed: 0, noMatch: 0, rejectedByAi: 0, results: [] })
  })

  it('only dates the attempt when the AI gives no usable answer, so one bad night decides nobody', async () => {
    decide.mockRejectedValue(unusable())
    const result = await matchPendingArtists(10)
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0]![0]).toEqual({ where: { id: 'Omega', spotifyMatchStatus: 'PENDING' }, data: { spotifyMatchTriedAt: expect.any(Date) } })
    expect(result).toMatchObject({ aiFailures: 1, autoMatched: 0, needsReview: 0, noMatch: 0 })
  })

  it('writes nothing when the AI cannot be reached, so the artist is first in line the next night', async () => {
    decide.mockRejectedValue(new AiCheckError('overloaded'))
    await matchPendingArtists(10)
    expect(update).not.toHaveBeenCalled()
  })

  it('does not stop the run for a few unusable answers: artists the AI always fumbles must not block the rest', async () => {
    artists = ['A', 'B', 'C', 'D', 'E'].map(n => artist(n, true, true))
    decide.mockImplementation(byName)
    decide.mockRejectedValueOnce(unusable()).mockRejectedValueOnce(unusable()).mockRejectedValueOnce(unusable()).mockRejectedValueOnce(unusable())
    const result = await matchPendingArtists(10)
    expect(decide).toHaveBeenCalledTimes(5)
    expect(result).toMatchObject({ aiStopped: false, aiFailures: 4 })
  }, 30_000)

  it('stops after five unusable answers in a row, since that is the night and not the artists', async () => {
    artists = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(n => artist(n, true, true))
    decide.mockRejectedValue(unusable())
    const result = await matchPendingArtists(10)
    expect(decide).toHaveBeenCalledTimes(5)
    expect(result).toMatchObject({ aiStopped: true, aiFailures: 5 })
  }, 30_000)

  it('does not count the AI as unreachable across an answer of any kind, usable or not', async () => {
    artists = ['A', 'B', 'C', 'D', 'E', 'F'].map(n => artist(n, true, true))
    const down = () => new AiCheckError('overloaded')
    decide.mockImplementation(byName)
    decide.mockRejectedValueOnce(down()).mockRejectedValueOnce(down()).mockRejectedValueOnce(unusable()).mockRejectedValueOnce(down()).mockRejectedValueOnce(down())
    const result = await matchPendingArtists(10)
    expect(decide).toHaveBeenCalledTimes(6)
    expect(result).toMatchObject({ aiStopped: false, aiFailures: 5 })
  }, 30_000)

  it('takes new artists never tried first, then the longest since tried', async () => {
    queries = []
    await matchPendingArtists(10)
    const pending = queries.find(q => q.where.eventArtists && q.where.spotifyMatchCheckedAt === undefined && !q.where.OR)!
    expect(pending.orderBy).toEqual([{ spotifyMatchTriedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }])
  })

  it('leaves a new artist tried in the last week alone, so ones the AI always fumbles cost one try a week', async () => {
    queries = []
    await matchPendingArtists(10)
    const pending = queries.find(q => q.where.eventArtists && q.where.spotifyMatchCheckedAt === undefined && !q.where.OR)!
    const [{ OR: [never, before] }] = pending.where.AND as [{ OR: [unknown, { spotifyMatchTriedAt: { lt: Date } }] }]
    expect(never).toEqual({ spotifyMatchTriedAt: null })
    expect((Date.now() - before.spotifyMatchTriedAt.lt.getTime()) / 86_400_000).toBeCloseTo(7, 1)
  })

  it('sends a new artist to review, not to no match, when the AI found nobody on incomplete releases', async () => {
    decide.mockResolvedValue({ outcome: 'none', candidate: cand('thin'), note: 'Shared name. Only a soundtrack.', byAi: true, considered: ['thin'], incomplete: ['thin'] })
    const result = await matchPendingArtists(10)
    expect(update.mock.calls[0]![0].data).toMatchObject({ spotifyMatchStatus: 'NEEDS_REVIEW', spotifyId: 'thin' })
    expect(update.mock.calls[0]![0].data.spotifyMatchNote).toMatch(/without the full list of releases/i)
    expect(result).toMatchObject({ needsReview: 1, noMatch: 0, rejectedByAi: 0 })
  })

  it('leaves that artist unchecked and dated, so it is judged again when lookups are available', async () => {
    decide.mockResolvedValue({ outcome: 'none', candidate: cand('best'), note: 'Shared name.', byAi: true, considered: ['best', 'other'], incomplete: ['other'] })
    await matchPendingArtists(10)
    const data = update.mock.calls[0]![0].data
    expect(data).toMatchObject({ spotifyMatchStatus: 'NEEDS_REVIEW', spotifyMatchCheckedAt: null })
    expect(data.spotifyMatchTriedAt).toBeInstanceOf(Date)
  })

  it('does not stop for failures with successes between them', async () => {
    artists = ['A', 'B', 'C', 'D', 'E'].map(n => artist(n, true, true))
    const down = new AiCheckError('overloaded')
    decide.mockRejectedValueOnce(down).mockRejectedValueOnce(down).mockResolvedValueOnce(acceptByAi('x')).mockRejectedValueOnce(down).mockResolvedValueOnce(acceptByAi('y'))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ aiFailures: 3, aiStopped: false, autoMatched: 2 })
  }, 20_000)

  it('counts a match MusicBrainz confirmed', async () => {
    decide.mockResolvedValue({ outcome: 'accept', candidate: cand('lori'), source: 'musicbrainz', note: 'MusicBrainz links to the same Spotify artist.' })
    expect(await matchPendingArtists(10)).toMatchObject({ autoMatched: 1, confirmedByMusicbrainz: 1, acceptedByAi: 0 })
  })

  it('shares one small allowance of release lookups across the whole run', async () => {
    artists = [artist('One', true, true), artist('Two', true, true)]
    decide.mockResolvedValue(acceptByAi('x'))
    await matchPendingArtists(10)
    const budgets = decide.mock.calls.map(c => c[1])
    expect(budgets[0]).toBe(budgets[1])
    expect(budgets[0]!.remaining).toBe(20)
  })
})

describe('re-checking matches made before the AI check', () => {
  const existing = (name: string, status: Unchecked['spotifyMatchStatus'] = 'AUTO_MATCHED', playingSoon = true): Unchecked =>
    ({ id: name, name, spotifyId: `sp-${name}`, spotifyName: name, spotifyMatchStatus: status, playingSoon })

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    getPopularTracks.mockImplementation(async () => [{ uri: 'own-song' }])
    artists = []
    matched = []
    unchecked = [existing('Omega')]
  })
  const saved = () => update.mock.calls[0]![0].data

  it('keeps a match the rules or the AI confirm, and leaves its songs alone', async () => {
    decide.mockResolvedValue(acceptByAi('sp-Omega'))
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchSource: 'ai', spotifyMatchNote: 'Shared name. Releases are ska.', spotifyMatchFlagged: false })
    expect(saved().spotifyMatchCheckedAt).toBeInstanceOf(Date)
    expect(saved()).not.toHaveProperty('spotifyMatchStatus')
    expect(saved()).not.toHaveProperty('spotifyPopularTracks')
    expect(getPopularTracks).not.toHaveBeenCalled()
    expect(result).toMatchObject({ rechecked: 1, recheckKept: 1, processed: 0 })
    expect(update.mock.calls[0]![0].where).toMatchObject({ spotifyMatchCheckedAt: null })
  })

  it('keeps an unsure match in the playlists, flagged for a look', async () => {
    decide.mockResolvedValue(unsureByAi('sp-Omega'))
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchFlagged: true, spotifyMatchNote: 'Shared name. Could be either.' })
    expect(saved()).not.toHaveProperty('spotifyMatchStatus')
    expect(saved()).not.toHaveProperty('spotifyId')
    expect(result).toMatchObject({ rechecked: 1, recheckFlagged: 1 })
  })

  it('moves a match to review when the AI picks a different artist, naming both', async () => {
    decide.mockResolvedValue(acceptByAi('ska-omega'))
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'NEEDS_REVIEW', spotifyMatchFlagged: false })
    expect(saved().spotifyMatchNote).toContain('ska-omega')
    expect(saved().spotifyMatchNote).toContain('Releases are ska.')
    expect(saved()).not.toHaveProperty('spotifyId')
    expect(result).toMatchObject({ rechecked: 1, recheckToReview: 1 })
  })

  it('keeps a match in the playlists, flagged, when the AI found nobody but never saw the matched artist\'s full releases', async () => {
    decide.mockResolvedValue({ outcome: 'none', candidate: cand('sp-Omega'), note: 'Shared name. All reggaeton.', byAi: true, considered: ['sp-Omega'], incomplete: ['sp-Omega'] })
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchFlagged: true })
    expect(saved().spotifyMatchNote).toMatch(/without the full list of releases/i)
    expect(saved()).not.toHaveProperty('spotifyMatchStatus')
    expect(result).toMatchObject({ rechecked: 1, recheckFlagged: 1, recheckToReview: 0 })
  })

  it('leaves a match kept on incomplete releases unchecked, so it is looked at again when lookups are available', async () => {
    decide.mockResolvedValue({ outcome: 'none', candidate: cand('sp-Omega'), note: 'Shared name. All reggaeton.', byAi: true, considered: ['sp-Omega'], incomplete: ['sp-Omega'] })
    await matchPendingArtists(10)
    expect(saved()).not.toHaveProperty('spotifyMatchCheckedAt')
    expect(saved()).not.toHaveProperty('spotifyMatchSource')
    expect(saved().spotifyMatchTriedAt).toBeInstanceOf(Date)
  })

  it('keeps an artist in review, unchecked, when the AI found nobody on incomplete releases for its candidate', async () => {
    unchecked = [existing('Omega', 'NEEDS_REVIEW')]
    decide.mockResolvedValue({ outcome: 'none', candidate: cand('sp-Omega'), note: 'Shared name. All reggaeton.', byAi: true, considered: ['sp-Omega'], incomplete: ['sp-Omega'] })
    const result = await matchPendingArtists(10)
    expect(saved()).not.toHaveProperty('spotifyMatchStatus')
    expect(saved()).not.toHaveProperty('spotifyId')
    expect(saved()).not.toHaveProperty('spotifyMatchCheckedAt')
    expect(saved()).not.toHaveProperty('spotifyMatchSource')
    expect(saved().spotifyMatchTriedAt).toBeInstanceOf(Date)
    expect(result).toMatchObject({ recheckStillInReview: 1, recheckRejected: 0 })
  })

  it('only dates the attempt on a re-checked artist when the AI gives no usable answer', async () => {
    decide.mockRejectedValue(unusable())
    const result = await matchPendingArtists(10)
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0]![0]).toEqual({
      where: { id: 'Omega', spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchCheckedAt: null },
      data: { spotifyMatchTriedAt: expect.any(Date) },
    })
    expect(result).toMatchObject({ rechecked: 0, aiFailures: 1 })
  })

  it('writes nothing on a re-checked artist when the AI cannot be reached', async () => {
    decide.mockRejectedValue(new AiCheckError('overloaded'))
    const result = await matchPendingArtists(10)
    expect(update).not.toHaveBeenCalled()
    expect(result).toMatchObject({ rechecked: 0, aiFailures: 1 })
  })

  it('keeps an artist in review when the AI found nobody and any candidate it weighed had incomplete releases', async () => {
    unchecked = [existing('Omega', 'NEEDS_REVIEW')]
    decide.mockResolvedValue({ outcome: 'none', candidate: cand('sp-Omega'), note: 'Shared name.', byAi: true, considered: ['sp-Omega', 'other'], incomplete: ['other'] })
    const result = await matchPendingArtists(10)
    expect(saved()).not.toHaveProperty('spotifyMatchStatus')
    expect(saved().spotifyMatchNote).toMatch(/without the full list of releases for every Spotify artist weighed/i)
    expect(result).toMatchObject({ recheckStillInReview: 1, recheckRejected: 0 })
  })

  it('re-checks artists never tried first, and leaves one tried in the last week alone, so waiting artists cannot hold up the rest', async () => {
    queries = []
    await matchPendingArtists(10)
    const queue = queries.find(q => q.where.spotifyMatchCheckedAt === null)!
    expect(queue.orderBy).toEqual([{ spotifyMatchTriedAt: { sort: 'asc', nulls: 'first' } }, { spotifyMatchStatus: 'asc' }, { createdAt: 'asc' }])
    const [{ OR: [never, before] }] = queue.where.AND as [{ OR: [unknown, { spotifyMatchTriedAt: { lt: Date } }] }]
    expect(never).toEqual({ spotifyMatchTriedAt: null })
    const daysAgo = (Date.now() - before.spotifyMatchTriedAt.lt.getTime()) / 86_400_000
    expect(daysAgo).toBeGreaterThan(6.9)
    expect(daysAgo).toBeLessThan(7.1)
  })

  it('moves a match to review when the AI is unsure among candidates that do not include the stored artist', async () => {
    decide.mockResolvedValue(unsureByAi('a', ['a', 'b']))
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'NEEDS_REVIEW', spotifyMatchFlagged: false })
    expect(saved().spotifyMatchNote).toMatch(/matched Spotify artist was not among/i)
    expect(result).toMatchObject({ recheckToReview: 1, recheckFlagged: 0 })
  })

  it('moves a match to review when the name rules alone no longer support it', async () => {
    decide.mockResolvedValue({ outcome: 'unsure', candidate: cand('sp-Omega'), note: 'Name is close but not the same.', byAi: false, considered: ['sp-Omega'] })
    const result = await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'NEEDS_REVIEW' })
    expect(result).toMatchObject({ recheckToReview: 1 })
  })

  it('only writes to an artist still as it was when the run read it, so a person’s decision made meanwhile stands', async () => {
    decide.mockResolvedValue(noneByAi('sp-Omega'))
    guardRejects = true
    const result = await matchPendingArtists(10)
    guardRejects = false
    expect(update.mock.calls[0]![0].where).toMatchObject({ id: 'Omega', spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchCheckedAt: null })
    expect(result).toMatchObject({ rechecked: 0, recheckToReview: 0 })
  })

  it('moves a match to review, not straight to no match, when the AI finds nobody', async () => {
    decide.mockResolvedValue(noneByAi('sp-Omega'))
    await matchPendingArtists(10)
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'NEEDS_REVIEW', spotifyMatchNote: 'Shared name. All reggaeton.' })
    expect(saved()).not.toHaveProperty('spotifyId')
  })

  it('writes nothing and stops when Spotify refuses', async () => {
    unchecked = [existing('One'), existing('Two')]
    decide.mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await matchPendingArtists(10)
    expect(decide).toHaveBeenCalledTimes(1)
    expect(update).not.toHaveBeenCalled()
    expect(result).toMatchObject({ rateLimited: true })
  })

  it('carries on to the next artist after any other failure, writing nothing for the one that failed', async () => {
    unchecked = [existing('One'), existing('Two')]
    decide.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(acceptByAi('sp-Two'))
    const result = await matchPendingArtists(10)
    expect(result).toMatchObject({ rechecked: 1, errors: 1 })
    expect(update.mock.calls.map(u => u[0].where.id)).toEqual(['Two'])
  })

  describe('for an artist already in review', () => {
    beforeEach(() => { unchecked = [existing('Omega', 'NEEDS_REVIEW')] })

    it('accepts the AI’s pick and fetches its songs', async () => {
      decide.mockResolvedValue(acceptByAi('ska-omega'))
      const result = await matchPendingArtists(10)
      expect(saved()).toMatchObject({ spotifyMatchStatus: 'AUTO_MATCHED', spotifyId: 'ska-omega', spotifyPopularTracks: [{ uri: 'own-song' }] })
      expect(result).toMatchObject({ rechecked: 1, recheckAccepted: 1 })
    })

    it('becomes no match when the AI finds nobody, and the note keeps who the candidate was', async () => {
      decide.mockResolvedValue(noneByAi('sp-Omega'))
      const result = await matchPendingArtists(10)
      expect(saved()).toMatchObject({ spotifyMatchStatus: 'NO_MATCH', spotifyId: null })
      expect(saved().spotifyMatchNote).toBe('Shared name. All reggaeton. Was in review against Omega (sp-Omega).')
      expect(result).toMatchObject({ recheckRejected: 1, recheckAccepted: 0 })
    })

    it('stays in review with the note when the AI is unsure, keeping the candidate already there', async () => {
      decide.mockResolvedValue(unsureByAi('someone-else'))
      const result = await matchPendingArtists(10)
      expect(result).toMatchObject({ rechecked: 1, recheckStillInReview: 1 })
      expect(saved()).toMatchObject({ spotifyMatchNote: 'Shared name. Could be either.' })
      expect(saved()).not.toHaveProperty('spotifyId')
      expect(saved()).not.toHaveProperty('spotifyMatchStatus')
    })
  })

  it('comes after new artists playing soon and song re-picks, playing-soon matches first, then the backlog, then the rest', async () => {
    artists = [artist('New Friday', true, true), artist('Old Pending', true)]
    matched = [approved('Repick', true)]
    unchecked = [existing('Past Match', 'AUTO_MATCHED', false), existing('Soon Match')]
    const order: string[] = []
    decide.mockImplementation(async (a) => (order.push(a.name), acceptByAi(`sp-${a.name}`)))
    getPopularTracks.mockImplementation(async () => (order.push('songs'), [{ uri: 'own-song' }]))
    await matchPendingArtists(10)
    expect(order).toEqual(['New Friday', 'songs', 'songs', 'Soon Match', 'Old Pending', 'songs', 'Past Match'])
  }, 20_000)

  it('stops once the call budget is used', async () => {
    unchecked = ['A', 'B', 'C', 'D'].map(n => existing(n))
    decide.mockImplementation(async a => acceptByAi(`sp-${a.name}`))
    const result = await matchPendingArtists(10, 2)
    expect(result).toMatchObject({ rechecked: 2, budgetReached: true })
  })
})

describe('what a person decides in the admin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getPopularTracks.mockImplementation(async () => [{ uri: 'own-song' }])
  })
  const saved = () => update.mock.calls[0]![0].data

  it('records a chosen match as a person’s, checked now, and clears any flag and old reason', async () => {
    await manuallyMatchArtist('omega', 'ska-omega')
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'VERIFIED', spotifyMatchSource: 'manual', spotifyMatchNote: null, spotifyMatchFlagged: false })
    expect(saved().spotifyMatchCheckedAt).toBeInstanceOf(Date)
  })

  it('saves the chosen artist’s photo straight away', async () => {
    await manuallyMatchArtist('omega', 'ska-omega')
    expect(saved()).toMatchObject({ spotifyPhotoUrl: 'right', spotifyPhotoFor: 'ska-omega' })
    expect(saved().spotifyPhotoFetchedAt).toBeInstanceOf(Date)
  })

  it('clears the photo on a rejection or a reset', async () => {
    await markArtistNoMatch('omega')
    await resetArtistMatch('omega')
    for (const [args] of update.mock.calls) {
      expect(args.data).toMatchObject({ spotifyPhotoUrl: null, spotifyPhotoFor: null, spotifyPhotoFetchedAt: null })
    }
  })

  it('records a rejection the same way, so it is not re-checked', async () => {
    await markArtistNoMatch('omega')
    expect(saved()).toMatchObject({ spotifyMatchStatus: 'NO_MATCH', spotifyMatchSource: 'manual', spotifyMatchNote: null, spotifyMatchFlagged: false })
    expect(saved().spotifyMatchCheckedAt).toBeInstanceOf(Date)
  })

  it('wipes who decided and when on a reset, so the artist is matched afresh', async () => {
    await resetArtistMatch('omega')
    expect(saved()).toMatchObject({
      spotifyMatchStatus: 'PENDING', spotifyMatchSource: null, spotifyMatchNote: null, spotifyMatchCheckedAt: null, spotifyMatchFlagged: false,
    })
  })
})

describe('the weekly song refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    getPopularTracks.mockImplementation(async () => [{ uri: 'own-song' }])
    matched = [approved('One', true), approved('Two', true), approved('Three', true)]
  })

  it('skips artists whose songs need the refused releases lookup, and carries on', async () => {
    getPopularTracks
      .mockRejectedValueOnce(new SpotifyReleasesUnavailableError([{ trackId: 't', name: 'One', uri: 'own-song', durationMs: 1 }]))
      .mockImplementation(async () => [{ uri: 'own-song' }])
    const result = await refreshPopularTracks(30, 10)
    expect(result).toMatchObject({ updated: 2, waiting: 1, errors: 0, rateLimited: false })
    // A full set of songs is not replaced by a partial one; the attempt is dated so the artist goes to the back
    const first = update.mock.calls[0]![0]
    expect(first.where.id).toBe('One')
    expect(first.data).not.toHaveProperty('spotifyPopularTracks')
    expect(first.data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
  })

  it('stops at a rate limit', async () => {
    getPopularTracks.mockRejectedValue(new SpotifyRateLimitError('quota'))
    const result = await refreshPopularTracks(30, 100)
    expect(getPopularTracks).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ updated: 0, rateLimited: true })
  })

  it('stops once the call budget is used', async () => {
    const result = await refreshPopularTracks(30, 100, 2)
    expect(result.updated).toBe(2)
  })

  it('notes a failed attempt without touching the songs', async () => {
    getPopularTracks.mockRejectedValueOnce(new Error('404'))
    await refreshPopularTracks(30, 1)
    const { data } = update.mock.calls[0]![0]
    expect(data.spotifyTracksUpdatedAt).toBeInstanceOf(Date)
    expect(data).not.toHaveProperty('spotifyPopularTracks')
  })

  it('records that refreshed songs were chosen by artist ID', async () => {
    await refreshPopularTracks(30, 1)
    expect(update.mock.calls[0]![0].data.spotifyTracksById).toBe(true)
  })
})

