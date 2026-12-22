import { describe, it, expect, vi } from 'vitest'
import { decideMatch, type DecideDeps, type DecideInput } from '../decide'
import type { JudgeInput, Verdict } from '../judge'

const show = { title: 'Katie Porter: Clarinet and Electronics', venue: 'Epsilon Spires', town: 'Brattleboro, VT', date: '2026-12-20', genres: ['experimental'], about: null, otherActs: [] }
const about = (artistName: string, more: Partial<DecideInput> = {}): DecideInput =>
  ({ artistName, isTribute: false, hasUpcomingShow: true, events: [show], musicbrainz: null, ...more })

function spotify(found: { id: string; name: string }[], verdict: Verdict | Error = { verdict: 'unsure', reason: 'Not enough to go on.' }) {
  const deps = {
    searchArtists: vi.fn(async () => found),
    searchCatalogue: vi.fn(async () => found.map(f => ({ artistIds: [f.id], release: `${f.id} album`, year: '2024', type: 'album', song: `${f.id} song` }))),
    judge: vi.fn(async (_input: JudgeInput) => {
      if (verdict instanceof Error) throw verdict
      return verdict
    }),
  } satisfies DecideDeps
  return deps
}
const TWO_KATIES = [{ id: 'clarinet', name: 'Katie Porter' }, { id: 'narrator', name: 'Katie Porter' }]

describe('deciding a Spotify match', () => {
  it('is no match when Spotify finds nobody, without asking the AI', async () => {
    const deps = spotify([])
    expect(await decideMatch(about('Katie Porter'), deps)).toMatchObject({ outcome: 'none', byAi: false })
    expect(deps.judge).not.toHaveBeenCalled()
  })

  it('accepts a name nobody else has without looking anything else up', async () => {
    const deps = spotify([{ id: 'hm', name: 'Heather Maloney' }, { id: 'x', name: 'Heather Mae' }])
    const decision = await decideMatch(about('Heather Maloney'), deps)
    expect(decision).toMatchObject({ outcome: 'accept', source: 'name', candidate: { id: 'hm' } })
    expect(deps.searchCatalogue).not.toHaveBeenCalled()
    expect(deps.judge).not.toHaveBeenCalled()
  })

  it('shows the AI each same-name candidate with its releases and songs, and the shows', async () => {
    const deps = spotify(TWO_KATIES, { verdict: 'accept', candidateId: 'clarinet', reason: 'Releases are ambient clarinet.' })
    await decideMatch(about('Katie Porter'), deps)
    const input = deps.judge.mock.calls[0]![0]
    expect(input.artistName).toBe('Katie Porter')
    expect(input.events).toEqual([show])
    expect(input.candidates).toEqual([
      { id: 'clarinet', name: 'Katie Porter', url: 'https://open.spotify.com/artist/clarinet', releases: [{ name: 'clarinet album', year: '2024', type: 'album' }], songs: ['clarinet song'] },
      { id: 'narrator', name: 'Katie Porter', url: 'https://open.spotify.com/artist/narrator', releases: [{ name: 'narrator album', year: '2024', type: 'album' }], songs: ['narrator song'] },
    ])
  })

  it('accepts the candidate the AI picks, and keeps why', async () => {
    const deps = spotify(TWO_KATIES, { verdict: 'accept', candidateId: 'narrator', reason: 'Releases are ambient clarinet.' })
    expect(await decideMatch(about('Katie Porter'), deps)).toEqual({
      outcome: 'accept',
      source: 'ai',
      candidate: expect.objectContaining({ id: 'narrator' }),
      note: 'Shared name. Releases are ambient clarinet.',
    })
  })

  it('is no match when the AI says every candidate is someone else', async () => {
    const deps = spotify(TWO_KATIES, { verdict: 'none', reason: 'Both are audiobook narrators.' })
    expect(await decideMatch(about('Katie Porter'), deps)).toMatchObject({
      outcome: 'none', byAi: true, note: 'Shared name. Both are audiobook narrators.', candidate: { id: 'clarinet' },
    })
  })

  it('is unsure, with the best name candidate, when the AI is', async () => {
    const deps = spotify(TWO_KATIES)
    expect(await decideMatch(about('Katie Porter'), deps)).toMatchObject({
      outcome: 'unsure', byAi: true, candidate: { id: 'clarinet' }, note: 'Shared name. Not enough to go on.',
    })
  })

  it('says which candidates a "none" was reached on incomplete releases for, and does not show the AI that marker', async () => {
    const none = spotify(TWO_KATIES, { verdict: 'none', reason: 'Narrators.' })
    const decision = await decideMatch(about('Katie Porter'), none)
    expect(decision).toMatchObject({ outcome: 'none', incomplete: expect.any(Array) })
    if (decision.outcome === 'none') expect(decision.incomplete.every(id => decision.considered.includes(id))).toBe(true)
  })

  it('says which Spotify artists it weighed, so a re-check can tell whether the stored one was among them', async () => {
    expect(await decideMatch(about('Katie Porter'), spotify(TWO_KATIES))).toMatchObject({ outcome: 'unsure', considered: ['clarinet', 'narrator'] })
    const none = spotify(TWO_KATIES, { verdict: 'none', reason: 'Narrators.' })
    expect(await decideMatch(about('Katie Porter'), none)).toMatchObject({ outcome: 'none', considered: ['clarinet', 'narrator'] })
  })

  it('leaves a near-miss name to a person when the act has no show coming up', async () => {
    const deps = spotify([{ id: 'ruby', name: 'Ruby Vines' }])
    expect(await decideMatch(about('RubyVine', { hasUpcomingShow: false }), deps)).toMatchObject({ outcome: 'unsure', byAi: false, candidate: { id: 'ruby' } })
    expect(deps.judge).not.toHaveBeenCalled()
  })

  it('accepts on a trusted MusicBrainz link without asking the AI', async () => {
    const deps = spotify(TWO_KATIES)
    const musicbrainz = { status: 'VERIFIED', checkedAt: null, spotifyId: 'clarinet' }
    expect(await decideMatch(about('Katie Porter', { musicbrainz }), deps)).toMatchObject({ outcome: 'accept', source: 'musicbrainz', candidate: { id: 'clarinet' } })
    expect(deps.judge).not.toHaveBeenCalled()
  })

  it('passes on an AI failure, so the caller writes nothing', async () => {
    await expect(decideMatch(about('Katie Porter'), spotify(TWO_KATIES, new Error('overloaded')))).rejects.toThrow('overloaded')
  })

  it('hands the releases lookup to the evidence gathering', async () => {
    const deps = { ...spotify(TWO_KATIES), lookup: { fetch: vi.fn(async () => [{ name: 'Lichens', year: '2021', type: 'album' }]), budget: { remaining: 1 } } }
    await decideMatch(about('Katie Porter'), deps)
    expect(deps.lookup.fetch).toHaveBeenCalledTimes(1)
    expect(deps.judge.mock.calls[0]![0].candidates[0]!.releases.map(r => r.name)).toContain('Lichens')
  })
})
