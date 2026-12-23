import { describe, it, expect, vi, beforeEach } from 'vitest'

interface EventRow {
  title: string
  description: string | null
  summary: string | null
  startsAt: Date
  isCancelled: boolean
  canonicalGenres: string[]
  venue: { name: string; city: string | null; state: string | null } | null
  eventArtists: { artist: { id: string; name: string } }[]
}
const DAY = 86_400_000
const at = (days: number) => new Date(Date.now() + days * DAY)
const event = (title: string, days: number, more: Partial<EventRow> = {}): EventRow => ({
  title, description: null, summary: null, startsAt: at(days), isCancelled: false, canonicalGenres: [],
  venue: { name: 'The Drake', city: 'Amherst', state: 'MA' }, eventArtists: [], ...more,
})

let events: EventRow[] = []
let artistRow: Record<string, unknown> | null = null
vi.mock('../../../utils/prisma', () => ({
  prisma: {
    event: { findMany: async () => events },
    artist: { findUnique: async () => artistRow },
  },
}))
const searchArtist = vi.fn(async (_name: string, _limit: number) => [{ id: 'a', name: 'Omega' }, { id: 'b', name: 'Omega' }])
const searchCatalogue = vi.fn(async () => [])
const getArtistReleases = vi.fn(async () => [])
vi.mock('../../spotify/index', () => ({ spotifyService: { searchArtist, searchCatalogue, getArtistReleases } }))
const judgeMatch = vi.fn(async (_input: unknown) => ({ verdict: 'unsure', reason: 'Hard to say.' }))
class UnusableAnswerError extends Error {}
vi.mock('../judge', () => ({ UnusableAnswerError, judgeMatch: (input: unknown) => judgeMatch(input) }))
const reportModelFailure = vi.fn()
vi.mock('../../llm', () => ({ reportModelFailure }))
vi.mock('../../alerting', () => ({ reportProviderFailure: vi.fn() }))

const { decideSpotifyMatch, AiCheckError } = await import('../spotify-decision')
const OMEGA = { id: 'omega', name: 'Omega' }
const budget = () => ({ remaining: 20 })
const shown = () => judgeMatch.mock.calls[0]![0] as { events: { title: string; date: string; venue: string | null; town: string | null; about: string | null; otherActs: string[]; genres: string[] }[] }

describe('deciding a Spotify match for one of our artists', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    events = [event('Omega', 5)]
    artistRow = { musicbrainzMatchStatus: 'PENDING', musicbrainzMatchCheckedAt: null, musicbrainzSpotifyId: null }
  })

  it('asks Spotify for ten candidates', async () => {
    await decideSpotifyMatch(OMEGA, budget())
    expect(searchArtist).toHaveBeenCalledWith('Omega', 10)
  })

  it('shows the AI up to three shows, the next ones first, then the latest past ones', async () => {
    events = [event('Long ago', -300), event('Last month', -30), event('Next week', 7), event('Tomorrow', 1)]
    await decideSpotifyMatch(OMEGA, budget())
    expect(shown().events.map(e => e.title)).toEqual(['Tomorrow', 'Next week', 'Last month'])
  })

  it('describes a show by its venue, town, genres, summary and the other acts', async () => {
    events = [event('The Toasters, Omega', 5, {
      summary: 'NYC ska legends.',
      description: 'A much longer description.',
      canonicalGenres: ['ska'],
      venue: { name: 'Marigold Theater', city: 'Easthampton', state: 'MA' },
      eventArtists: [{ artist: { id: 'omega', name: 'Omega' } }, { artist: { id: 't', name: 'The Toasters' } }],
    })]
    await decideSpotifyMatch(OMEGA, budget())
    expect(shown().events[0]).toMatchObject({
      venue: 'Marigold Theater', town: 'Easthampton, MA', genres: ['ska'], about: 'NYC ska legends.', otherActs: ['The Toasters'],
    })
  })

  it('falls back to the start of the description when there is no summary', async () => {
    events = [event('Omega', 5, { description: 'x'.repeat(1000) })]
    await decideSpotifyMatch(OMEGA, budget())
    expect(shown().events[0]!.about).toHaveLength(400)
  })

  it('does not cut a description in the middle of an emoji', async () => {
    events = [event('Omega', 5, { description: 'x'.repeat(399) + '🎷 and more' })]
    await decideSpotifyMatch(OMEGA, budget())
    expect(shown().events[0]!.about).toBe('x'.repeat(399) + '🎷')
  })

  it('treats an act as a tribute when one of its shows reads like one', async () => {
    searchArtist.mockResolvedValueOnce([{ id: 'c', name: 'Heather Maloney' }])
    events = [event('A Tribute to Heather Maloney', 5)]
    await decideSpotifyMatch({ id: 'x', name: 'Heather Maloney' }, budget())
    expect(judgeMatch).toHaveBeenCalled()
  })

  it('does not count a cancelled or past show as coming up', async () => {
    searchArtist.mockResolvedValue([{ id: 'r', name: 'Ruby Vines' }])
    events = [event('RubyVine', 5, { isCancelled: true }), event('RubyVine', -5)]
    const decision = await decideSpotifyMatch({ id: 'x', name: 'RubyVine' }, budget())
    expect(decision).toMatchObject({ outcome: 'unsure', byAi: false })
    expect(judgeMatch).not.toHaveBeenCalled()
    searchArtist.mockResolvedValue([{ id: 'a', name: 'Omega' }, { id: 'b', name: 'Omega' }])
  })

  it('uses the run’s allowance for release lookups', async () => {
    const lookups = { remaining: 1 }
    await decideSpotifyMatch(OMEGA, lookups)
    expect(getArtistReleases).toHaveBeenCalledTimes(1)
    expect(lookups.remaining).toBe(0)
  })

  it('accepts on a MusicBrainz link from a match made under the stricter rules', async () => {
    searchArtist.mockResolvedValueOnce([{ id: 'a', name: 'Lori McKenna' }, { id: 'b', name: 'Lori McKenna' }])
    artistRow = { musicbrainzMatchStatus: 'AUTO_MATCHED', musicbrainzMatchCheckedAt: new Date(), musicbrainzSpotifyId: 'b' }
    expect(await decideSpotifyMatch({ id: 'x', name: 'Lori McKenna' }, budget())).toMatchObject({ outcome: 'accept', source: 'musicbrainz', candidate: { id: 'b' } })
  })

  it('marks an unusable answer as that kind of failure the first time', async () => {
    judgeMatch.mockRejectedValueOnce(new UnusableAnswerError('cut off'))
    await expect(decideSpotifyMatch(OMEGA, budget())).rejects.toMatchObject({ unusable: true })
  })

  it('reports an AI failure and marks it as one, so nothing is written', async () => {
    const down = Object.assign(new Error('Overloaded'), { status: 529 })
    judgeMatch.mockRejectedValueOnce(down)
    await expect(decideSpotifyMatch(OMEGA, budget())).rejects.toBeInstanceOf(AiCheckError)
    expect(reportModelFailure).toHaveBeenCalledWith(down, 'claude-haiku-5-5', 'artist matching')
  })
})
