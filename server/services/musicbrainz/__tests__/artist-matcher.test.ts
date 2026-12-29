import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Prisma } from '@prisma/client'

type Status = 'PENDING' | 'AUTO_MATCHED' | 'NEEDS_REVIEW' | 'VERIFIED' | 'NO_MATCH'

interface Row {
  id: string
  name: string
  hasMusicEvent: boolean
  playingSoon: boolean
  eventArtists: { event: { startsAt: Date } }[]
  createdAt: Date
  musicbrainzFetchedAt: Date | null
  musicbrainzId: string | null
  musicbrainzMatchStatus: Status
  musicbrainzMatchCheckedAt: Date | null
  musicbrainzSpotifyId: string | null
  spotifyId: string | null
  spotifyMatchStatus: Status
  spotifyMatchCheckedAt: Date | null
  [field: string]: unknown
}
interface Where {
  id?: string | { notIn: string[] }
  musicbrainzMatchStatus?: Status | { in: Status[] }
  musicbrainzMatchCheckedAt?: null
  musicbrainzId?: string | { not: null }
  spotifyMatchStatus?: Status
  spotifyId?: { not: string }
  spotifyMatchCheckedAt?: { not: null }
  eventArtists?: { some: { event: { isMusic: boolean; startsAt?: unknown } } }
}
interface Entry {
  id: string
  name: string
  tags: string[]
  relatedArtistIds: string[]
  spotifyId: string | null
  urls: { official?: string; wikidata?: string; bandcamp?: string; soundcloud?: string }
  socialLinks: { instagram?: string }
}

let rows: Row[] = []
let shown: { asked: unknown; ordered: unknown }[] = []
let writes: { where: Where; data: Record<string, unknown> }[] = []

const matches = (row: Row, where: Where): boolean => {
  const { id, musicbrainzMatchStatus: status, eventArtists } = where
  if (typeof id === 'string' && row.id !== id) return false
  if (typeof id === 'object' && id.notIn.includes(row.id)) return false
  if (typeof status === 'string' && row.musicbrainzMatchStatus !== status) return false
  if (typeof status === 'object' && !status.in.includes(row.musicbrainzMatchStatus)) return false
  if (where.musicbrainzMatchCheckedAt === null && row.musicbrainzMatchCheckedAt !== null) return false
  if (typeof where.musicbrainzId === 'string' && row.musicbrainzId !== where.musicbrainzId) return false
  if (typeof where.musicbrainzId === 'object' && row.musicbrainzId === null) return false
  if (where.spotifyMatchStatus && row.spotifyMatchStatus !== where.spotifyMatchStatus) return false
  if (where.spotifyId && (row.spotifyId === null || row.spotifyId === where.spotifyId.not)) return false
  if (where.spotifyMatchCheckedAt && row.spotifyMatchCheckedAt === null) return false
  if (eventArtists) {
    const { event } = eventArtists.some
    if (!event.isMusic || !(event.startsAt ? row.playingSoon : row.hasMusicEvent)) return false
  }
  return true
}
const write = ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
  writes.push({ where, data })
  const hit = rows.filter(row => matches(row, where))
  // The database stores Prisma's "no value" marker for a JSON column as NULL
  const stored = Object.fromEntries(Object.entries(data).map(([field, value]) => [field, value === Prisma.DbNull ? null : value]))
  hit.forEach(row => Object.assign(row, stored))
  return { count: hit.length }
}

type Order = { createdAt?: 'asc'; musicbrainzFetchedAt?: { sort: 'asc'; nulls: 'first' } }
/** Ascending on each field in turn, as the queries ask; a null date sorts first */
const ordered = (found: Row[], orderBy: Order | Order[] | undefined): Row[] => {
  const fields = [orderBy ?? []].flat().map(o => Object.keys(o)[0] as 'createdAt' | 'musicbrainzFetchedAt')
  return [...found].sort((a, b) => {
    for (const field of fields) {
      const difference = (a[field]?.getTime() ?? -Infinity) - (b[field]?.getTime() ?? -Infinity)
      if (difference) return difference
    }
    return 0
  })
}

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    artist: {
      findMany: async ({ where, take, orderBy, select }: { where: Where; take: number; orderBy?: Order | Order[]; select?: { eventArtists?: { where: { event: unknown } } } }) => {
        if (select?.eventArtists) shown.push({ asked: where.eventArtists!.some.event, ordered: select.eventArtists.where.event })
        return ordered(rows.filter(row => matches(row, where)), orderBy).slice(0, take).map(row => ({ ...row }))
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = rows.find(row => row.id === where.id)
        return found ? { ...found } : null
      },
      update: async (args: { where: Where; data: Record<string, unknown> }) => write(args),
      updateMany: async (args: { where: Where; data: Record<string, unknown> }) => write(args),
      count: async () => 0,
    },
  },
}))

class MusicBrainzUnavailableError extends Error {}
const searchArtist = vi.fn<(name: string) => Promise<{ id: string; name: string }[]>>(async () => [])
const fetchArtistData = vi.fn<(mbid: string) => Promise<Entry | null>>(async () => null)
vi.mock('../index', () => ({
  MusicBrainzUnavailableError,
  musicBrainzService: {
    searchArtist: (name: string) => searchArtist(name),
    fetchArtistData: (mbid: string) => fetchArtistData(mbid),
    fetchWikipediaDescription: async () => 'A singer-songwriter from Massachusetts.',
  },
}))

const { matchPendingArtists, manuallyMatchArtist, markArtistNoMatch, resetArtistMatch } = await import('../artist-matcher')

// Each artist is a day newer than the one made before it, unless a test says otherwise
let made = 0
const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n))
const row = (name: string, over: Partial<Row> = {}): Row => ({
  id: name,
  name,
  hasMusicEvent: true,
  playingSoon: false,
  eventArtists: [],
  createdAt: day(made++),
  musicbrainzFetchedAt: null,
  musicbrainzId: null,
  musicbrainzMatchStatus: 'PENDING',
  musicbrainzMatchCheckedAt: null,
  musicbrainzSpotifyId: null,
  spotifyId: null,
  spotifyMatchStatus: 'PENDING',
  spotifyMatchCheckedAt: null,
  ...over,
})
/** A match made before the stricter rules, with the details it copied */
const matchedBefore = (name: string, status: Status, over: Partial<Row> = {}): Row =>
  row(name, {
    musicbrainzId: `mb-${name}`,
    musicbrainzMatchStatus: status,
    musicbrainzFetchedAt: day(0),
    musicbrainzTags: ['folk'],
    musicbrainzDescription: 'A band.',
    website: 'https://example.com',
    socialLinks: { instagram: 'https://instagram.com/someone' },
    ...over,
  })
const entry = (name: string, over: Partial<Entry> = {}): Entry => ({
  id: `mb-${name}`,
  name,
  tags: ['country', 'americana'],
  relatedArtistIds: ['mb-related'],
  spotifyId: null,
  urls: { official: 'https://lorimckenna.com', wikidata: 'https://www.wikidata.org/wiki/Q1' },
  socialLinks: { instagram: 'https://instagram.com/lorimckenna' },
  ...over,
})
const saved = (id: string) => rows.find(r => r.id === id)!
const attempted = (result: { results: { artistName: string }[] }) => result.results.map(r => r.artistName)
const checkedBySpotify = new Date('2026-12-20')

describe('matching artists on MusicBrainz', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 })
    vi.clearAllMocks()
    made = 0
    searchArtist.mockReset()
    fetchArtistData.mockReset()
    searchArtist.mockImplementation(async () => [])
    fetchArtistData.mockImplementation(async () => null)
    rows = []
    writes = []
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('a new artist', () => {
    it('is matched when one MusicBrainz artist has the same name, and its details are copied', async () => {
      rows = [row('Lori McKenna')]
      searchArtist.mockResolvedValue([{ id: 'mb-lori', name: 'Lori McKenna' }, { id: 'mb-other', name: 'Lori McKennitt' }])
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { id: 'mb-lori', spotifyId: 'sp-lori' }))

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ processed: 1, autoMatched: 1, errors: 0 })
      expect(saved('Lori McKenna')).toMatchObject({
        musicbrainzMatchStatus: 'AUTO_MATCHED',
        musicbrainzId: 'mb-lori',
        musicbrainzName: 'Lori McKenna',
        musicbrainzSpotifyId: 'sp-lori',
        musicbrainzMatchConfidence: 1,
        musicbrainzTags: ['country', 'americana'],
        musicbrainzDescription: 'A singer-songwriter from Massachusetts.',
        website: 'https://lorimckenna.com',
        socialLinks: { instagram: 'https://instagram.com/lorimckenna' },
      })
      expect(saved('Lori McKenna').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
      expect(saved('Lori McKenna').musicbrainzMatchNote).toContain('Same name')
    })

    it('goes to review, with nothing copied, when the name is only close', async () => {
      rows = [row('Rev Tor Band')]
      searchArtist.mockResolvedValue([{ id: 'mb-tor', name: 'TOR BAND' }])

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ processed: 1, autoMatched: 0, needsReview: 1 })
      expect(fetchArtistData).not.toHaveBeenCalled()
      expect(saved('Rev Tor Band')).toMatchObject({
        musicbrainzMatchStatus: 'NEEDS_REVIEW',
        musicbrainzId: 'mb-tor',
        musicbrainzName: 'TOR BAND',
        musicbrainzSpotifyId: null,
        musicbrainzTags: [],
        musicbrainzDescription: null,
        website: null,
        socialLinks: null,
      })
      expect(saved('Rev Tor Band').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
      expect(saved('Rev Tor Band').musicbrainzMatchNote).toContain('TOR BAND')
    })

    it('goes to review when several MusicBrainz artists share the name', async () => {
      rows = [row('Omega')]
      searchArtist.mockResolvedValue([{ id: 'mb-1', name: 'Omega' }, { id: 'mb-2', name: 'Omega' }])

      await matchPendingArtists()

      expect(fetchArtistData).not.toHaveBeenCalled()
      expect(saved('Omega')).toMatchObject({ musicbrainzMatchStatus: 'NEEDS_REVIEW', musicbrainzId: 'mb-1' })
      expect(saved('Omega').musicbrainzMatchNote).toContain('share this name')
    })

    it('is marked as not on MusicBrainz when nothing is close', async () => {
      rows = [row('Wurlitzer Brothers')]
      searchArtist.mockResolvedValue([{ id: 'mb-z', name: 'Zyx' }])

      const result = await matchPendingArtists()

      expect(result.noMatch).toBe(1)
      expect(saved('Wurlitzer Brothers')).toMatchObject({ musicbrainzMatchStatus: 'NO_MATCH', musicbrainzId: null, musicbrainzName: null })
      expect(saved('Wurlitzer Brothers').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it('is matched to a MusicBrainz ID it already carries when that entry has the same name', async () => {
      rows = [row('Katie Porter', { musicbrainzId: 'mb-katie' })]
      fetchArtistData.mockResolvedValue(entry('Katie Porter', { id: 'mb-katie' }))

      await matchPendingArtists()

      expect(searchArtist).not.toHaveBeenCalled()
      expect(saved('Katie Porter')).toMatchObject({
        musicbrainzMatchStatus: 'AUTO_MATCHED',
        musicbrainzId: 'mb-katie',
        musicbrainzName: 'Katie Porter',
        musicbrainzMatchConfidence: 1,
        musicbrainzTags: ['country', 'americana'],
      })
    })

    it('goes to review, with nothing copied, when the ID it carries is an entry with another name', async () => {
      rows = [row('Rev Tor Band', { musicbrainzId: 'mb-tor' })]
      fetchArtistData.mockResolvedValue(entry('TOR BAND', { id: 'mb-tor', spotifyId: 'sp-tor' }))

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ autoMatched: 0, needsReview: 1, spotifyQueued: 0 })
      expect(saved('Rev Tor Band')).toMatchObject({
        musicbrainzMatchStatus: 'NEEDS_REVIEW',
        musicbrainzId: 'mb-tor',
        musicbrainzName: 'TOR BAND',
        musicbrainzSpotifyId: null,
        musicbrainzTags: [],
        musicbrainzDescription: null,
        website: null,
        socialLinks: null,
      })
      expect(saved('Rev Tor Band').musicbrainzMatchConfidence).toBeLessThan(0.9)
    })

    it('does not take the Spotify link of the ID it carries when other MusicBrainz artists share the name', async () => {
      rows = [row('Omega', { musicbrainzId: 'mb-1', spotifyId: 'sp-ours', spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchCheckedAt: checkedBySpotify })]
      fetchArtistData.mockResolvedValue(entry('Omega', { id: 'mb-1', spotifyId: 'sp-theirs' }))
      searchArtist.mockResolvedValue([{ id: 'mb-1', name: 'Omega' }, { id: 'mb-2', name: 'Omega' }])

      const result = await matchPendingArtists()

      expect(result.spotifyQueued).toBe(0)
      expect(saved('Omega')).toMatchObject({ musicbrainzMatchStatus: 'AUTO_MATCHED', musicbrainzSpotifyId: null, spotifyMatchCheckedAt: checkedBySpotify })
    })

    it('is matched across dots and spacing in initials', async () => {
      rows = [row('BB King')]
      searchArtist.mockResolvedValue([{ id: 'mb-bb', name: 'B.B. King' }])
      fetchArtistData.mockResolvedValue(entry('B.B. King', { id: 'mb-bb' }))

      await matchPendingArtists()

      expect(saved('BB King')).toMatchObject({ musicbrainzMatchStatus: 'AUTO_MATCHED', musicbrainzName: 'B.B. King' })
    })

    it('is searched for by name when MusicBrainz no longer has the ID it carries', async () => {
      rows = [row('Katie Porter', { musicbrainzId: 'mb-gone' })]
      searchArtist.mockResolvedValue([{ id: 'mb-katie', name: 'Katie Porter' }])
      fetchArtistData.mockImplementation(async id => (id === 'mb-katie' ? entry('Katie Porter', { id }) : null))

      await matchPendingArtists()

      expect(saved('Katie Porter')).toMatchObject({ musicbrainzMatchStatus: 'AUTO_MATCHED', musicbrainzId: 'mb-katie' })
    })

    it('stays pending when its details cannot be fetched', async () => {
      rows = [row('Lori McKenna')]
      searchArtist.mockResolvedValue([{ id: 'mb-lori', name: 'Lori McKenna' }])
      fetchArtistData.mockRejectedValue(new MusicBrainzUnavailableError('timed out'))

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ autoMatched: 0, errors: 1 })
      expect(writes.map(w => Object.keys(w.data))).toEqual([['musicbrainzFetchedAt']])
      expect(saved('Lori McKenna')).toMatchObject({ musicbrainzMatchStatus: 'PENDING', musicbrainzId: null, musicbrainzMatchCheckedAt: null })
    })

    it('keeps a decision a person made while the run was working', async () => {
      rows = [row('Lori McKenna')]
      searchArtist.mockImplementation(async () => {
        saved('Lori McKenna').musicbrainzMatchStatus = 'NO_MATCH'
        return []
      })

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ processed: 0, noMatch: 0 })
      expect(saved('Lori McKenna').musicbrainzMatchCheckedAt).toBeNull()
    })
  })

  describe('the order of a run', () => {
    it('takes the oldest artists first', async () => {
      rows = [row('Newest', { createdAt: day(30) }), row('Oldest', { createdAt: day(1) }), row('Middle', { createdAt: day(15) })]

      expect(attempted(await matchPendingArtists(2))).toEqual(['Oldest', 'Middle'])
    })

    it('takes the artist with the soonest show first, however long the others have waited', async () => {
      const plays = (n: number) => ({ playingSoon: true, eventArtists: [{ event: { startsAt: day(400 + n) } }] })
      rows = [row('Added First', plays(20)), row('Added Second', plays(9)), row('Added Last', plays(2))]

      expect(attempted(await matchPendingArtists(2))).toEqual(['Added Last', 'Added Second'])
    })

    it('goes by shows still to come and not cancelled, not by past ones', async () => {
      shown = []
      await matchPendingArtists()
      expect(shown).toHaveLength(1)
      expect(shown[0]!.ordered).toEqual(shown[0]!.asked)
      expect(shown[0]!.asked).toMatchObject({ isMusic: true, isCancelled: false, startsAt: { gte: expect.any(Date) } })
    })

    it('takes the oldest matches first when re-checking', async () => {
      rows = [
        matchedBefore('Newer', 'AUTO_MATCHED', { createdAt: day(30) }),
        matchedBefore('Older', 'AUTO_MATCHED', { createdAt: day(1) }),
      ]
      fetchArtistData.mockImplementation(async id => entry(id.replace('mb-', ''), { id }))

      expect(attempted(await matchPendingArtists(1))).toEqual(['Older'])
    })

    it('puts an artist whose lookup failed for its own reason behind the others the next night', async () => {
      rows = [row('Refused'), row('Fine'), row('Also Fine')]
      searchArtist.mockImplementation(async (name) => {
        if (name === 'Refused') throw new Error('MusicBrainz API error: 400 - bad query')
        return []
      })

      const first = await matchPendingArtists(1)
      expect(first).toMatchObject({ errors: 1, stoppedEarly: false })
      expect(saved('Refused')).toMatchObject({ musicbrainzMatchStatus: 'PENDING', musicbrainzMatchCheckedAt: null })

      expect(attempted(await matchPendingArtists(1))).toEqual(['Fine'])
      expect(attempted(await matchPendingArtists(2))).toEqual(['Also Fine', 'Refused'])
    })

    it('does not let three artists MusicBrainz never answers for stop the job night after night', async () => {
      rows = [row('Stuck One'), row('Stuck Two'), row('Stuck Three'), row('Fine'), row('Also Fine')]
      searchArtist.mockImplementation(async (name) => {
        if (name.startsWith('Stuck')) throw new MusicBrainzUnavailableError('timed out')
        return []
      })

      const first = await matchPendingArtists()
      expect(first).toMatchObject({ stoppedEarly: true, errors: 3, noMatch: 0 })
      expect(attempted(first)).toEqual(['Stuck One', 'Stuck Two', 'Stuck Three'])
      for (const name of ['Stuck One', 'Stuck Two', 'Stuck Three']) {
        expect(saved(name)).toMatchObject({ musicbrainzMatchStatus: 'PENDING', musicbrainzMatchCheckedAt: null, musicbrainzId: null })
      }

      const second = await matchPendingArtists()
      expect(attempted(second).slice(0, 2)).toEqual(['Fine', 'Also Fine'])
      expect(second.noMatch).toBe(2)
      expect(saved('Fine').musicbrainzMatchStatus).toBe('NO_MATCH')
    })

    it('does not date an attempt on a match that was settled while the run was working', async () => {
      const fetched = day(0)
      rows = [matchedBefore('Lori McKenna', 'AUTO_MATCHED')]
      fetchArtistData.mockImplementation(async () => {
        // A person verifies it while the request is out
        Object.assign(saved('Lori McKenna'), { musicbrainzMatchStatus: 'VERIFIED', musicbrainzMatchCheckedAt: new Date() })
        throw new MusicBrainzUnavailableError('timed out')
      })

      await matchPendingArtists()

      expect(saved('Lori McKenna').musicbrainzFetchedAt).toEqual(fetched)
    })

    it('takes artists playing soon first, then matches not yet re-checked, then the backlog', async () => {
      rows = [
        row('Old Pending'),
        matchedBefore('Old Match', 'AUTO_MATCHED'),
        matchedBefore('Match Playing Friday', 'AUTO_MATCHED', { playingSoon: true }),
        row('Pending Playing Friday', { playingSoon: true }),
      ]
      fetchArtistData.mockImplementation(async id => entry(id.replace('mb-', ''), { id }))

      const result = await matchPendingArtists()

      expect(attempted(result)).toEqual(['Pending Playing Friday', 'Match Playing Friday', 'Old Pending', 'Old Match'])
    })

    it('re-checks automatic matches first, then those a person verified, then those in review', async () => {
      rows = [
        matchedBefore('In Review', 'NEEDS_REVIEW'),
        matchedBefore('Verified', 'VERIFIED'),
        matchedBefore('Automatic', 'AUTO_MATCHED'),
      ]
      fetchArtistData.mockImplementation(async id => entry(id.replace('mb-', ''), { id }))

      expect(attempted(await matchPendingArtists())).toEqual(['Automatic', 'Verified', 'In Review'])
    })

    it('stops at the limit', async () => {
      rows = [row('One', { playingSoon: true }), matchedBefore('Two', 'AUTO_MATCHED', { playingSoon: true }), row('Three')]
      fetchArtistData.mockImplementation(async id => entry(id.replace('mb-', ''), { id }))

      expect(attempted(await matchPendingArtists(2))).toEqual(['One', 'Two'])
    })

    it('handles 150 artists a night unless told otherwise', async () => {
      rows = Array.from({ length: 160 }, (_, i) => row(`Artist ${i}`))

      expect((await matchPendingArtists()).processed).toBe(150)
    })

    it('leaves out people who only appear at non-music events', async () => {
      rows = [row('Paula Poundstone', { hasMusicEvent: false }), row('Zyn')]

      expect(attempted(await matchPendingArtists())).toEqual(['Zyn'])
    })

    it('leaves an artist as it was when MusicBrainz stays busy, and stops after three in a row', async () => {
      rows = [row('One'), row('Two'), row('Three'), row('Four')]
      searchArtist.mockRejectedValue(new MusicBrainzUnavailableError('503'))

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ errors: 3, stoppedEarly: true, noMatch: 0 })
      expect(searchArtist).toHaveBeenCalledTimes(3)
      expect(rows.every(r => r.musicbrainzMatchStatus === 'PENDING' && r.musicbrainzMatchCheckedAt === null)).toBe(true)
    })

    it('starts no more artists once the run has taken 25 minutes', async () => {
      rows = [row('One'), row('Two'), row('Three')]
      searchArtist.mockImplementation(async () => {
        vi.setSystemTime(Date.now() + 13 * 60_000)
        return []
      })

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ processed: 2, outOfTime: true })
      expect(saved('Three').musicbrainzMatchStatus).toBe('PENDING')
    })

    it('carries on after an artist MusicBrainz could not answer for', async () => {
      rows = [row('One'), row('Two'), row('Three'), row('Four')]
      searchArtist
        .mockRejectedValueOnce(new MusicBrainzUnavailableError('503'))
        .mockRejectedValueOnce(new MusicBrainzUnavailableError('503'))
        .mockResolvedValue([])

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ errors: 2, stoppedEarly: false, noMatch: 2 })
    })
  })

  describe('an existing match looked at again', () => {
    it('stands when the names are the same, keeping its details and gaining the name and Spotify link', async () => {
      rows = [matchedBefore('The Suitcase Junket', 'AUTO_MATCHED')]
      fetchArtistData.mockResolvedValue(entry('Suitcase Junket', { id: 'mb-The Suitcase Junket', spotifyId: 'sp-junket' }))
      searchArtist.mockResolvedValue([{ id: 'mb-The Suitcase Junket', name: 'Suitcase Junket' }, { id: 'mb-other', name: 'Suitcase' }])

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ processed: 0, rechecked: 1, recheckKept: 1, recheckToReview: 0 })
      expect(searchArtist).toHaveBeenCalledTimes(1)
      expect(saved('The Suitcase Junket')).toMatchObject({
        musicbrainzMatchStatus: 'AUTO_MATCHED',
        musicbrainzName: 'Suitcase Junket',
        musicbrainzSpotifyId: 'sp-junket',
        musicbrainzTags: ['folk'],
        musicbrainzDescription: 'A band.',
        website: 'https://example.com',
        socialLinks: { instagram: 'https://instagram.com/someone' },
      })
      expect(saved('The Suitcase Junket').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it('stands, but without the Spotify link, when other MusicBrainz artists share the name', async () => {
      rows = [matchedBefore('Omega', 'AUTO_MATCHED', { spotifyId: 'sp-ours', spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchCheckedAt: checkedBySpotify })]
      fetchArtistData.mockResolvedValue(entry('Omega', { spotifyId: 'sp-theirs' }))
      searchArtist.mockResolvedValue([{ id: 'mb-Omega', name: 'Omega' }, { id: 'mb-other', name: 'OMEGA' }])

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ rechecked: 1, recheckKept: 1, spotifyQueued: 0 })
      expect(saved('Omega')).toMatchObject({
        musicbrainzMatchStatus: 'AUTO_MATCHED',
        musicbrainzName: 'Omega',
        musicbrainzSpotifyId: null,
        musicbrainzTags: ['folk'],
        website: 'https://example.com',
        spotifyMatchCheckedAt: checkedBySpotify,
      })
      expect(saved('Omega').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
      expect(saved('Omega').musicbrainzMatchNote).toContain('share')
    })

    it('needs no search when the entry has no Spotify link to vouch for', async () => {
      rows = [matchedBefore('Omega', 'AUTO_MATCHED')]
      fetchArtistData.mockResolvedValue(entry('Omega'))

      await matchPendingArtists()

      expect(searchArtist).not.toHaveBeenCalled()
      expect(saved('Omega')).toMatchObject({ musicbrainzMatchStatus: 'AUTO_MATCHED', musicbrainzSpotifyId: null })
    })

    it('stands when the names differ only in dots and spacing', async () => {
      rows = [matchedBefore('REM', 'AUTO_MATCHED')]
      fetchArtistData.mockResolvedValue(entry('R.E.M.'))

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ recheckKept: 1, recheckToReview: 0 })
      expect(saved('REM')).toMatchObject({ musicbrainzMatchStatus: 'AUTO_MATCHED', musicbrainzTags: ['folk'], website: 'https://example.com' })
    })

    it('goes to review, and loses what it copied, when the names differ', async () => {
      rows = [matchedBefore('Rev Tor Band', 'AUTO_MATCHED')]
      fetchArtistData.mockResolvedValue(entry('TOR BAND', { spotifyId: 'sp-tor' }))

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ rechecked: 1, recheckKept: 0, recheckToReview: 1 })
      const artist = saved('Rev Tor Band')
      expect(artist).toMatchObject({
        musicbrainzMatchStatus: 'NEEDS_REVIEW',
        musicbrainzId: 'mb-Rev Tor Band',
        musicbrainzName: 'TOR BAND',
        musicbrainzSpotifyId: null,
        musicbrainzTags: [],
        musicbrainzDescription: null,
        musicbrainzRelatedIds: [],
        website: null,
        socialLinks: null,
      })
      expect(searchArtist).not.toHaveBeenCalled()
      expect(artist.musicbrainzMatchConfidence).toBeLessThan(0.9)
      expect(artist.musicbrainzMatchNote).toContain('TOR BAND')
    })

    it('stays in review and loses what it copied when it was in review and the names differ', async () => {
      rows = [matchedBefore('Cartoon', 'NEEDS_REVIEW')]
      fetchArtistData.mockResolvedValue(entry('Cartoons'))

      await matchPendingArtists()

      expect(saved('Cartoon')).toMatchObject({ musicbrainzMatchStatus: 'NEEDS_REVIEW', musicbrainzTags: [], website: null, socialLinks: null })
      expect(saved('Cartoon').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it('stays in review with its details when it was in review and the names are the same', async () => {
      rows = [matchedBefore('Omega', 'NEEDS_REVIEW')]
      fetchArtistData.mockResolvedValue(entry('Omega', { spotifyId: 'sp-omega' }))

      await matchPendingArtists()

      expect(searchArtist).not.toHaveBeenCalled()
      expect(saved('Omega')).toMatchObject({ musicbrainzMatchStatus: 'NEEDS_REVIEW', musicbrainzSpotifyId: null, musicbrainzTags: ['folk'], website: 'https://example.com' })
      expect(saved('Omega').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it('only gains the name and Spotify link when a person verified it', async () => {
      rows = [matchedBefore('Bunnies', 'VERIFIED', { musicbrainzMatchConfidence: 1 })]
      fetchArtistData.mockResolvedValue(entry('The Bunnies of Doom', { spotifyId: 'sp-bunnies' }))

      await matchPendingArtists()

      expect(saved('Bunnies')).toMatchObject({
        musicbrainzMatchStatus: 'VERIFIED',
        musicbrainzName: 'The Bunnies of Doom',
        musicbrainzSpotifyId: 'sp-bunnies',
        musicbrainzMatchConfidence: 1,
        musicbrainzTags: ['folk'],
        website: 'https://example.com',
      })
      expect(saved('Bunnies').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it('goes to review when MusicBrainz no longer has the entry', async () => {
      rows = [matchedBefore('Dragpath', 'AUTO_MATCHED')]
      fetchArtistData.mockResolvedValue(null)

      await matchPendingArtists()

      expect(saved('Dragpath')).toMatchObject({ musicbrainzMatchStatus: 'NEEDS_REVIEW', musicbrainzTags: [], website: null, socialLinks: null })
      expect(saved('Dragpath').musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it.each([
      ['MusicBrainz is out of reach', new MusicBrainzUnavailableError('503')],
      ['MusicBrainz refuses the request', new Error('MusicBrainz API error: 400 - bad')],
    ])('keeps its match and details when %s, with only the attempt dated', async (_why, error) => {
      rows = [matchedBefore('Dragpath', 'AUTO_MATCHED')]
      const before = { ...saved('Dragpath') }
      fetchArtistData.mockRejectedValue(error)

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ rechecked: 0, errors: 1 })
      expect(writes.map(w => Object.keys(w.data))).toEqual([['musicbrainzFetchedAt']])
      expect(saved('Dragpath')).toEqual({ ...before, musicbrainzFetchedAt: expect.any(Date) })
      expect(saved('Dragpath').musicbrainzMatchCheckedAt).toBeNull()
    })

    it('stands when the names differ only in punctuation, even where a new match would go to a person', async () => {
      rows = [matchedBefore('Mandy', 'AUTO_MATCHED')]
      fetchArtistData.mockResolvedValue(entry('M.A.N.D.Y.'))

      const result = await matchPendingArtists()

      expect(result).toMatchObject({ recheckKept: 1, recheckToReview: 0 })
      expect(saved('Mandy')).toMatchObject({ musicbrainzMatchStatus: 'AUTO_MATCHED', musicbrainzTags: ['folk'] })
    })

    it('goes to review when the names differ by a space', async () => {
      rows = [matchedBefore('Black Star', 'AUTO_MATCHED')]
      fetchArtistData.mockResolvedValue(entry('Blackstar'))

      expect(await matchPendingArtists()).toMatchObject({ recheckKept: 0, recheckToReview: 1 })
    })
  })

  describe('a Spotify link that disagrees with the Spotify match', () => {
    const disagreeing = (over: Partial<Row> = {}) =>
      matchedBefore('Lori McKenna', 'AUTO_MATCHED', {
        spotifyId: 'sp-ours',
        spotifyMatchStatus: 'AUTO_MATCHED',
        spotifyMatchCheckedAt: checkedBySpotify,
        ...over,
      })

    it('queues the Spotify match for another look, and not again until the link changes', async () => {
      rows = [disagreeing()]
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { spotifyId: 'sp-theirs' }))
      /** The Spotify job settles it, and the MusicBrainz match is put back in line to be looked at */
      const lookAgain = () => Object.assign(saved('Lori McKenna'), { spotifyMatchCheckedAt: checkedBySpotify, musicbrainzMatchCheckedAt: null })

      const first = await matchPendingArtists()
      expect(first.spotifyQueued).toBe(1)
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBeNull()

      lookAgain()
      const second = await matchPendingArtists()
      expect(second).toMatchObject({ rechecked: 1, spotifyQueued: 0 })
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBe(checkedBySpotify)

      lookAgain()
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { spotifyId: 'sp-moved' }))
      const third = await matchPendingArtists()
      expect(third).toMatchObject({ rechecked: 1, spotifyQueued: 1 })
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBeNull()
    })

    it('does nothing when the link agrees', async () => {
      rows = [disagreeing()]
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { spotifyId: 'sp-ours' }))

      expect((await matchPendingArtists()).spotifyQueued).toBe(0)
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBe(checkedBySpotify)
    })

    it('never queues a Spotify match a person verified', async () => {
      rows = [disagreeing({ spotifyMatchStatus: 'VERIFIED' })]
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { spotifyId: 'sp-theirs' }))

      expect((await matchPendingArtists()).spotifyQueued).toBe(0)
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBe(checkedBySpotify)
    })

    it('does nothing when the MusicBrainz match itself went to review', async () => {
      rows = [disagreeing({ id: 'Rev Tor Band', name: 'Rev Tor Band' })]
      fetchArtistData.mockResolvedValue(entry('TOR BAND', { spotifyId: 'sp-theirs' }))

      expect((await matchPendingArtists()).spotifyQueued).toBe(0)
      expect(saved('Rev Tor Band').spotifyMatchCheckedAt).toBe(checkedBySpotify)
    })

    it('queues the Spotify match when a new MusicBrainz match brings the link', async () => {
      rows = [row('Lori McKenna', { spotifyId: 'sp-ours', spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchCheckedAt: checkedBySpotify })]
      searchArtist.mockResolvedValue([{ id: 'mb-lori', name: 'Lori McKenna' }])
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { spotifyId: 'sp-theirs' }))

      expect((await matchPendingArtists()).spotifyQueued).toBe(1)
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBeNull()
    })

    it('queues the Spotify match when a person picks a MusicBrainz entry that links elsewhere, and not again for the same link', async () => {
      rows = [disagreeing({ musicbrainzMatchStatus: 'NEEDS_REVIEW' })]
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { spotifyId: 'sp-theirs' }))

      await manuallyMatchArtist('Lori McKenna', 'mb-Lori McKenna')
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBeNull()

      saved('Lori McKenna').spotifyMatchCheckedAt = checkedBySpotify
      await manuallyMatchArtist('Lori McKenna', 'mb-Lori McKenna')
      expect(saved('Lori McKenna').spotifyMatchCheckedAt).toBe(checkedBySpotify)
    })
  })

  describe('a decision made by a person', () => {
    it('replaces everything the earlier match copied', async () => {
      rows = [matchedBefore('Lori McKenna', 'NEEDS_REVIEW', { musicbrainzMatchNote: 'Name is close.' })]
      fetchArtistData.mockResolvedValue(entry('Lori McKenna', { id: 'mb-right', spotifyId: 'sp-lori', urls: {}, socialLinks: {} }))

      await manuallyMatchArtist('Lori McKenna', 'mb-right')

      const artist = saved('Lori McKenna')
      expect(artist).toMatchObject({
        musicbrainzMatchStatus: 'VERIFIED',
        musicbrainzId: 'mb-right',
        musicbrainzName: 'Lori McKenna',
        musicbrainzSpotifyId: 'sp-lori',
        musicbrainzMatchNote: null,
        musicbrainzTags: ['country', 'americana'],
        website: null,
      })
      expect(artist.socialLinks).toBeNull()
      expect(artist.musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it('that the artist is not on MusicBrainz removes the match and what it copied', async () => {
      rows = [matchedBefore('Rev Tor Band', 'NEEDS_REVIEW', { musicbrainzName: 'TOR BAND', musicbrainzSpotifyId: 'sp-tor', musicbrainzMatchNote: 'Name is close.' })]

      await markArtistNoMatch('Rev Tor Band')

      const artist = saved('Rev Tor Band')
      expect(artist).toMatchObject({
        musicbrainzMatchStatus: 'NO_MATCH',
        musicbrainzId: null,
        musicbrainzName: null,
        musicbrainzSpotifyId: null,
        musicbrainzMatchNote: null,
        musicbrainzTags: [],
        website: null,
      })
      expect(artist.socialLinks).toBeNull()
      expect(artist.musicbrainzMatchCheckedAt).toBeInstanceOf(Date)
    })

    it('to start over leaves nothing that looks already checked', async () => {
      rows = [matchedBefore('Rev Tor Band', 'NEEDS_REVIEW', { musicbrainzName: 'TOR BAND', musicbrainzSpotifyId: 'sp-tor', musicbrainzMatchNote: 'Name is close.', musicbrainzMatchCheckedAt: new Date() })]

      await resetArtistMatch('Rev Tor Band')

      expect(saved('Rev Tor Band')).toMatchObject({
        musicbrainzMatchStatus: 'PENDING',
        musicbrainzId: null,
        socialLinks: null,
        musicbrainzName: null,
        musicbrainzSpotifyId: null,
        musicbrainzMatchNote: null,
        musicbrainzMatchCheckedAt: null,
        musicbrainzTags: [],
        website: null,
      })

      // The next night it is searched for like any new artist, and the old candidate is not taken on trust
      searchArtist.mockResolvedValue([{ id: 'mb-tor', name: 'TOR BAND' }])
      await matchPendingArtists()

      expect(searchArtist).toHaveBeenCalledWith('Rev Tor Band')
      expect(fetchArtistData).not.toHaveBeenCalled()
      expect(saved('Rev Tor Band')).toMatchObject({ musicbrainzMatchStatus: 'NEEDS_REVIEW', musicbrainzId: 'mb-tor', musicbrainzTags: [], website: null })
    })
  })
})
