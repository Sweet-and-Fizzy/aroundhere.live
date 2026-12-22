import { describe, it, expect } from 'vitest'
import { decideByRules, scoreCandidates, type RulesInput } from '../rules'

const spotify = (id: string, name: string) => ({ id, name })
const input = (over: Partial<RulesInput> & Pick<RulesInput, 'artistName' | 'candidates'>): RulesInput => ({
  isTribute: false,
  hasUpcomingShow: false,
  musicbrainz: null,
  ...over,
})
const decide = (artistName: string, found: { id: string; name: string }[], over: Partial<RulesInput> = {}) =>
  decideByRules(input({ artistName, candidates: scoreCandidates(artistName, found), ...over }))

describe('deciding a Spotify match by rules', () => {
  it('accepts a unique name of more than one word', () => {
    const d = decide('Lori McKenna', [spotify('lm', 'Lori McKenna'), spotify('x', 'Lori McKennitt')])
    expect(d).toMatchObject({ kind: 'accept', source: 'name', candidate: { id: 'lm' } })
  })

  it('sends a name shared by two Spotify artists to the AI check', () => {
    const d = decide('Mark Robinson', [spotify('a', 'Mark Robinson'), spotify('b', 'Mark Robinson'), spotify('c', 'Marc Robins')])
    expect(d.kind).toBe('judge')
    if (d.kind !== 'judge') return
    expect(d.reasons).toContain('shared name')
    // Both namesakes, plus the best of the rest
    expect(d.candidates.map(c => c.id)).toEqual(['a', 'b', 'c'])
  })

  it('sends a one-word name to the AI check even when Spotify lists one', () => {
    const d = decide('Bunnies', [spotify('b', 'Bunnies')])
    expect(d).toMatchObject({ kind: 'judge', reasons: ['one-word name'] })
  })

  it('counts "The Omega" as a one-word name', () => {
    expect(decide('The Omega', [spotify('o', 'Omega')]).kind).toBe('judge')
  })

  it('sends a tribute act to the AI check', () => {
    const d = decide('Slip Not', [spotify('s', 'Slip Not')], { isTribute: true })
    expect(d).toMatchObject({ kind: 'judge', reasons: ['tribute or cover act'] })
  })

  it('judges at most four candidates', () => {
    const d = decide('Omega', ['a', 'b', 'c', 'd', 'e', 'f'].map(id => spotify(id, 'Omega')))
    expect(d.kind === 'judge' && d.candidates).toHaveLength(4)
  })

  it('sends a near-miss name to the AI check only when a show is coming up', () => {
    const found = [spotify('k', 'Kathleen Parks Trio Live')]
    expect(decide('Kathleen Parks', found, { hasUpcomingShow: true })).toMatchObject({ kind: 'judge', reasons: ['near-miss name'] })
    expect(decide('Kathleen Parks', found)).toMatchObject({ kind: 'review', candidate: { id: 'k' } })
  })

  it('finds no match when nothing is close', () => {
    expect(decide('Kathleen Parks', [spotify('z', 'Zebra')]).kind).toBe('none')
    expect(decide('Kathleen Parks', []).kind).toBe('none')
  })
})

describe('what MusicBrainz says about the Spotify match', () => {
  const lori = [spotify('lm', 'Lori McKenna'), spotify('other', 'Lori McKenna')]
  const trusted = { status: 'AUTO_MATCHED', checkedAt: new Date(), spotifyId: 'lm' } as const

  it('accepts a shared name without the AI check when a trusted MusicBrainz match agrees', () => {
    const d = decide('Lori McKenna', lori, { musicbrainz: trusted })
    expect(d).toMatchObject({ kind: 'accept', source: 'musicbrainz', candidate: { id: 'lm' } })
  })

  it('accepts on a hand-verified MusicBrainz match too', () => {
    const d = decide('Lori McKenna', lori, { musicbrainz: { status: 'VERIFIED', checkedAt: null, spotifyId: 'lm' } })
    expect(d.kind).toBe('accept')
  })

  it('ignores agreement from a MusicBrainz match made under the old loose rules', () => {
    const d = decide('Rev Tor Band', [spotify('tor', 'Rev Tor Band'), spotify('t2', 'Rev Tor Band')], {
      musicbrainz: { status: 'AUTO_MATCHED', checkedAt: null, spotifyId: 'tor' },
    })
    expect(d.kind).toBe('judge')
  })

  it('never lets MusicBrainz settle a one-word name', () => {
    const d = decide('Cartoon', [spotify('c', 'Cartoon')], { musicbrainz: { ...trusted, spotifyId: 'c' } })
    expect(d.kind).toBe('judge')
  })

  it('sends a unique name to the AI check when MusicBrainz points at a different Spotify artist', () => {
    const d = decide('Juliana Hatfield', [spotify('jh', 'Juliana Hatfield')], { musicbrainz: { ...trusted, spotifyId: 'someone-else' } })
    expect(d).toMatchObject({ kind: 'judge', reasons: ['MusicBrainz lists a different Spotify artist'] })
  })

  it('ignores a MusicBrainz match that is still in review', () => {
    const d = decide('Juliana Hatfield', [spotify('jh', 'Juliana Hatfield')], {
      musicbrainz: { status: 'NEEDS_REVIEW', checkedAt: new Date(), spotifyId: 'someone-else' },
    })
    expect(d.kind).toBe('accept')
  })
})
