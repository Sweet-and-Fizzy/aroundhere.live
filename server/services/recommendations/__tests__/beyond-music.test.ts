import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScoredEvent, UserProfile } from '../index'

// Picks are music unless a person chose other kinds of event. Events that are
// not music have no embedding and no genres, so neither can be asked of them.

const queryRaw = vi.fn()
const prismaFake = { $queryRaw: queryRaw, event: { findMany: vi.fn(async () => []) } }
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))

const { findCandidateEvents, rankByArea, rankRecommendations, scoreEventsForUser } = await import('../index')

const from = new Date('2026-12-23T12:00:00Z')
const to = new Date('2026-12-30T12:00:00Z')

const event = (over: Partial<ScoredEvent['event']>): ScoredEvent['event'] => ({
  id: 'e', title: 'E', slug: 'e', startsAt: from, coverCharge: null, canonicalGenres: [], eventType: 'MUSIC', isMusic: true,
  imageUrl: null, venue: null, artists: [], summary: null, ...over,
})
const comedy = event({ id: 'comedy', eventType: 'COMEDY', isMusic: false })
const person = (over: Partial<UserProfile>): UserProfile => ({
  id: 'u1', areaIds: ['pv'], tasteProfileEmbedding: [1], favoriteVenueIds: [], favoriteGenres: [], favoriteEventTypes: [],
  favoriteArtistIds: [], interestDescription: null, attendingEventIds: [], attendanceGenres: [], attendanceVenueIds: [],
  attendanceEventTypes: [], ...over,
})

beforeEach(() => {
  queryRaw.mockReset()
  queryRaw.mockResolvedValue([])
})

describe('which events can be picked', () => {
  it.each([[[]], [['e1']]])('takes in the kinds chosen, embedded or not (leaving out %j)', async (excluded) => {
    await findCandidateEvents(from, to, excluded, 50, ['pv'], ['COMEDY'])
    const sql = (queryRaw.mock.lastCall![0] as string[]).join('?').replace(/\s+/g, ' ')
    expect(sql).toContain('(("isMusic" = true AND embedding IS NOT NULL) OR ("isMusic" = false AND "eventType"::text = ANY(?)))')
    // Private events are never picks, whatever a person has saved as a kind
    expect(sql).toContain(`"eventType" IS DISTINCT FROM 'PRIVATE'`)
    expect(queryRaw.mock.lastCall!.slice(1)).toContainEqual(['COMEDY'])
  })
})

describe('how an event that is not music is scored', () => {
  it('is a pick for someone who chose its kind', async () => {
    const scored = await scoreEventsForUser([comedy], person({ favoriteEventTypes: ['COMEDY'] }))
    expect(rankRecommendations(scored).map(r => r.reasons)).toEqual([['Comedy event']])
  })

  it('is a pick before their profile has been worked out', async () => {
    const scored = await scoreEventsForUser([comedy], person({ favoriteEventTypes: ['COMEDY'], tasteProfileEmbedding: null }))
    expect(rankRecommendations(scored)).toHaveLength(1)
  })

  it('is not marked down for having no genres', async () => {
    queryRaw.mockResolvedValue([{ id: 'folk', similarity: 0.4 }])
    const folk = event({ id: 'folk', canonicalGenres: ['folk'] })
    const scored = await scoreEventsForUser([folk, comedy], person({ favoriteEventTypes: ['COMEDY'], favoriteGenres: ['folk'] }))
    const by = Object.fromEntries(scored.map(s => [s.event.id, s.score]))
    expect(by.comedy).toBeGreaterThan(by.folk!)
  })

  it('leaves the scores of music as they were', async () => {
    queryRaw.mockResolvedValue([{ id: 'folk', similarity: 0.4 }])
    const [folk] = await scoreEventsForUser([event({ id: 'folk', canonicalGenres: ['folk'] })], person({ favoriteGenres: ['folk'] }))
    expect(folk!.score).toBeCloseTo(0.19)
  })

  it('names every kind in words', async () => {
    const kinds = ['SPOKEN_WORD', 'GAMES']
    const scored = await scoreEventsForUser(kinds.map(k => event({ id: k, eventType: k, isMusic: false })), person({ favoriteEventTypes: kinds }))
    expect(scored.map(s => s.reasons[0])).toEqual(['Spoken Word event', 'Games event'])
  })
})

describe('a list with music and other kinds in it', () => {
  const scored = (id: string, score: number, isMusic: boolean) => ({ event: event({ id, title: id, isMusic }), score, confidence: 1, reasons: [], embeddingSimilarity: null })
  const nights = Array.from({ length: 8 }, (_, i) => scored(`game${i}`, 0.23, false))

  it('gives other kinds no more than half, so weekly game nights do not push the music out', () => {
    const music = Array.from({ length: 4 }, (_, i) => scored(`folk${i}`, 0.18, true))
    const ids = rankRecommendations([...nights, ...music], 0.15, 6).map(r => r.event.id)
    expect(ids).toEqual(['game0', 'game1', 'game2', 'folk0', 'folk1', 'folk2'])
  })

  it('still fills the list when there is not enough music', () => {
    const ids = rankRecommendations([...nights, scored('folk', 0.18, true)], 0.15, 6).map(r => r.event.id)
    expect(ids).toEqual(['game0', 'game1', 'game2', 'game3', 'game4', 'folk'])
  })

  it('keeps a third of the places for chosen kinds in a week full of better-scoring music', () => {
    const music = Array.from({ length: 12 }, (_, i) => scored(`folk${i}`, 0.4, true))
    const ids = rankRecommendations([...nights, ...music]).map(r => r.event.id)
    expect(ids).toEqual(['folk0', 'folk1', 'folk2', 'folk3', 'folk4', 'folk5', 'folk6', 'game0', 'game1', 'game2'])
    expect(rankRecommendations([nights[0]!, ...music]).map(r => r.event.id).slice(-2)).toEqual(['folk8', 'game0'])
    expect(rankRecommendations(music)).toHaveLength(10)
  })

  it('takes turns between the kinds chosen when they match equally, so the earliest does not take every place', () => {
    const of = (id: string, eventType: string) => {
      const pick = scored(id, 0.23, false)
      return { ...pick, event: { ...pick.event, eventType } }
    }
    const music = Array.from({ length: 12 }, (_, i) => scored(`folk${i}`, 0.4, true))
    const others = [of('dance1', 'DANCE'), of('dance2', 'DANCE'), of('dance3', 'DANCE'), of('comedy', 'COMEDY'), of('film', 'FILM')]
    expect(rankRecommendations([...others, ...music]).map(r => r.event.id).slice(-3)).toEqual(['dance1', 'comedy', 'film'])
  })

  it('gives the best match when only one is asked for', () => {
    expect(rankRecommendations([scored('folk', 0.18, true), ...nights], 0.15, 1).map(r => r.event.id)).toEqual(['game0'])
  })

  it('lists a run of the same event once, and the same title at another venue as well', () => {
    const at = (id: string, venue: string) => {
      const show = scored(id, 0.23, false)
      return { ...show, event: { ...show.event, title: 'On Ice', venue: { id: venue, name: venue, slug: venue, city: null } } } as ScoredEvent
    }
    expect(rankRecommendations([at('fri', 'arena'), at('sat', 'arena'), at('sun', 'hall')]).map(r => r.event.id)).toEqual(['fri', 'sun'])
  })
})

describe('picks from several areas', () => {
  const scored = (id: string, regionId: string, score: number, title = id): ScoredEvent => ({ event: event({ id, title, regionId }), score, confidence: 1, reasons: [], embeddingSimilarity: null })
  const busy = Array.from({ length: 12 }, (_, i) => scored(`city${i}`, 'boston', 0.9 - i / 100))
  const quiet = [scored('home1', 'pv', 0.3), scored('home2', 'pv', 0.2)]

  it('take turns, so a busy area does not have every place', () => {
    const ids = rankByArea([...busy, ...quiet], ['pv', 'boston'], 0.15, 6).map(r => r.event.id)
    expect(ids).toEqual(['city0', 'city1', 'city2', 'city3', 'home1', 'home2'])
  })

  it('leave a place unfilled by a weak match to another area', () => {
    const ids = rankByArea([...busy, scored('weak', 'pv', 0.05)], ['pv', 'boston'], 0.15, 3).map(r => r.event.id)
    expect(ids).toEqual(['city0', 'city1', 'city2'])
  })

  it('give an odd place to the account’s own area', () => {
    expect(rankByArea([...busy, ...quiet], ['pv', 'boston'], 0.15, 1).map(r => r.event.id)).toEqual(['home1'])
  })

  it('are ranked as ever for one area', () => {
    expect(rankByArea(busy, ['boston'], 0.15, 6)).toEqual(rankRecommendations(busy, 0.15, 6))
  })
})
