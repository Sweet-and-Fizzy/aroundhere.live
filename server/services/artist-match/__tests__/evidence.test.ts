import { describe, it, expect, vi } from 'vitest'
import { gatherReleases, type CatalogueHit } from '../evidence'
import { SpotifyReleasesUnavailableError, SpotifyRateLimitError } from '../../spotify/types'

const KATIE = { id: 'clarinet', name: 'Katie Porter' }
const NARRATOR = { id: 'narrator', name: 'Katie Porter' }
const hit = (artistIds: string[], release: string, song: string | null = null, year = '2025', type = 'album'): CatalogueHit =>
  ({ artistIds, release, year, type, song })
/** Enough releases that no candidate needs the lookup */
const plenty = (id: string, prefix = 'R') => [1, 2, 3].map(n => hit([id], `${prefix}${n}`))

describe('gathering what each Spotify candidate has released', () => {
  it('gives each candidate only the releases that carry its ID', async () => {
    const search = vi.fn(async () => [hit([KATIE.id], 'Conversation No. 1'), hit([NARRATOR.id], 'Bind, Book 3', null, '2015'), hit(['someone-else'], 'Unrelated')])
    const found = await gatherReleases([KATIE, NARRATOR], search)
    expect(found.get(KATIE.id)!.releases).toEqual([{ name: 'Conversation No. 1', year: '2025', type: 'album' }])
    expect(found.get(NARRATOR.id)!.releases).toEqual([{ name: 'Bind, Book 3', year: '2015', type: 'album' }])
  })

  it('lists a release once however many of its songs turn up', async () => {
    const search = vi.fn(async () => [hit([NARRATOR.id], 'Bind'), hit([NARRATOR.id], 'Bind', 'Chapter 35'), hit([NARRATOR.id], 'Bind', 'Chapter 49')])
    const found = await gatherReleases([NARRATOR], search)
    expect(found.get(NARRATOR.id)!.releases).toHaveLength(1)
    expect(found.get(NARRATOR.id)!.songs).toEqual(['Chapter 35', 'Chapter 49'])
  })

  it('keeps at most ten releases and five songs for a candidate', async () => {
    const hits = Array.from({ length: 14 }, (_, i) => hit([KATIE.id], `Release ${i}`, `Song ${i}`))
    const found = await gatherReleases([KATIE], vi.fn(async () => hits))
    expect(found.get(KATIE.id)!.releases).toHaveLength(10)
    expect(found.get(KATIE.id)!.songs).toHaveLength(5)
  })

  it('searches once for candidates that share a name', async () => {
    const search = vi.fn(async () => [...plenty(KATIE.id), ...plenty(NARRATOR.id)])
    await gatherReleases([KATIE, NARRATOR], search)
    expect(search.mock.calls).toEqual([['Katie Porter', 0]])
  })

  it('searches under each candidate’s own name when the names differ', async () => {
    const bas = { id: 'bas', name: 'Bas' }
    const search = vi.fn(async (name: string) => (name === 'Bas' ? plenty('bas', 'Milky Way ') : plenty(KATIE.id)))
    const found = await gatherReleases([KATIE, bas], search)
    expect(search.mock.calls.map(c => c[0])).toEqual(['Katie Porter', 'Bas'])
    expect(found.get('bas')!.releases[0]!.name).toBe('Milky Way 1')
  })

  it('treats names that differ only in capitals as one name', async () => {
    const search = vi.fn(async () => [...plenty('a'), ...plenty('b')])
    await gatherReleases([{ id: 'a', name: 'TYR' }, { id: 'b', name: 'Tyr' }], search)
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('looks one page further when a candidate has nothing on the first', async () => {
    const search = vi.fn(async (_name: string, page: number) =>
      page === 0 ? plenty(NARRATOR.id) : plenty(KATIE.id))
    const found = await gatherReleases([KATIE, NARRATOR], search)
    expect(search.mock.calls.map(c => c[1])).toEqual([0, 1])
    expect(found.get(KATIE.id)!.releases).toHaveLength(3)
  })

  it('never looks past the second page, and reports a candidate with nothing as empty', async () => {
    const search = vi.fn(async () => plenty(NARRATOR.id))
    const found = await gatherReleases([KATIE, NARRATOR], search)
    expect(search).toHaveBeenCalledTimes(2)
    expect(found.get(KATIE.id)).toEqual({ releases: [], songs: [], incomplete: true })
  })

  it('does not ask for a second page when the first came back empty', async () => {
    const search = vi.fn(async () => [])
    await gatherReleases([KATIE], search)
    expect(search).toHaveBeenCalledTimes(1)
  })
})

describe('filling in from the releases lookup when the search finds little', () => {
  const soundtrack = [hit([KATIE.id], 'Sing (Soundtrack)', 'Bunny Song')]
  const albums = [{ name: 'Horror Spectrum', year: '2019', type: 'album' }, { name: 'Sing (Soundtrack)', year: '2016', type: 'album' }]

  it('looks up a candidate with fewer than three releases, and adds what is new', async () => {
    const fetch = vi.fn(async () => albums)
    const found = await gatherReleases([KATIE], vi.fn(async () => soundtrack), { fetch, budget: { remaining: 5 } })
    expect(fetch).toHaveBeenCalledWith(KATIE.id)
    expect(found.get(KATIE.id)!.releases.map(r => r.name)).toEqual(['Sing (Soundtrack)', 'Horror Spectrum'])
    expect(found.get(KATIE.id)!.songs).toEqual(['Bunny Song'])
  })

  it('leaves a candidate with three or more releases alone', async () => {
    const fetch = vi.fn(async () => albums)
    await gatherReleases([KATIE], vi.fn(async () => plenty(KATIE.id)), { fetch, budget: { remaining: 5 } })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('spends from the budget, and stops when it is used up', async () => {
    const budget = { remaining: 1 }
    const fetch = vi.fn(async () => albums)
    await gatherReleases([KATIE, NARRATOR], vi.fn(async () => []), { fetch, budget })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(budget.remaining).toBe(0)
  })

  it('carries on with the search evidence when Spotify refuses the lookup, and stops asking', async () => {
    const budget = { remaining: 5 }
    const fetch = vi.fn(async () => { throw new SpotifyReleasesUnavailableError([]) })
    const found = await gatherReleases([KATIE, NARRATOR], vi.fn(async () => soundtrack), { fetch, budget })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(budget.remaining).toBe(0)
    expect(found.get(KATIE.id)!.releases).toHaveLength(1)
  })

  it('says which candidates it has only a thin search result for, when no lookup could fill them in', async () => {
    const fetch = vi.fn(async () => albums)
    const full = await gatherReleases([KATIE], vi.fn(async () => soundtrack), { fetch, budget: { remaining: 5 } })
    expect(full.get(KATIE.id)!.incomplete).toBe(false)
    const spent = await gatherReleases([KATIE, NARRATOR], vi.fn(async () => soundtrack), { fetch, budget: { remaining: 1 } })
    expect(spent.get(KATIE.id)!.incomplete).toBe(false)
    expect(spent.get(NARRATOR.id)!.incomplete).toBe(true)
    const none = await gatherReleases([KATIE], vi.fn(async () => soundtrack))
    expect(none.get(KATIE.id)!.incomplete).toBe(true)
    const refused = vi.fn(async () => { throw new SpotifyReleasesUnavailableError([]) })
    expect((await gatherReleases([KATIE], vi.fn(async () => soundtrack), { fetch: refused, budget: { remaining: 5 } })).get(KATIE.id)!.incomplete).toBe(true)
    expect((await gatherReleases([KATIE], vi.fn(async () => plenty(KATIE.id)))).get(KATIE.id)!.incomplete).toBe(false)
  })

  it('passes on any other failure', async () => {
    const fetch = vi.fn(async () => { throw new SpotifyRateLimitError('quota') })
    await expect(gatherReleases([KATIE], vi.fn(async () => []), { fetch, budget: { remaining: 5 } })).rejects.toBeInstanceOf(SpotifyRateLimitError)
  })

  it('makes no lookup when none is offered', async () => {
    const found = await gatherReleases([KATIE], vi.fn(async () => soundtrack))
    expect(found.get(KATIE.id)!.releases).toHaveLength(1)
  })
})
