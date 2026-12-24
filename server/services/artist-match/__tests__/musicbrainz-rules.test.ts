import { describe, it, expect } from 'vitest'
import { decideMusicBrainzMatch, musicBrainzNameConfidence } from '../musicbrainz-rules'

const found = (...names: string[]) => names.map((name, i) => ({ id: `mb-${i}`, name }))

describe('deciding a MusicBrainz match from names', () => {
  it('accepts the same name when nobody else has it', () => {
    const decision = decideMusicBrainzMatch('Lori McKenna', found('Lori McKenna', 'Lori McKenna Trio Tribute'))
    expect(decision).toMatchObject({ status: 'AUTO_MATCHED', candidate: { id: 'mb-0', confidence: 1 } })
  })

  it('sends a shared name to a person, with how many share it', () => {
    const decision = decideMusicBrainzMatch('Omega', found('Omega', 'Omega', 'OMEGA', 'Omega Tribe'))
    expect(decision).toMatchObject({ status: 'NEEDS_REVIEW', candidate: { id: 'mb-0' } })
    expect(decision.note).toContain('3')
  })

  it('does not accept Rev Tor Band as TOR BAND', () => {
    const decision = decideMusicBrainzMatch('Rev Tor Band', found('TOR BAND'))
    expect(decision).toMatchObject({ status: 'NEEDS_REVIEW', candidate: { name: 'TOR BAND' } })
    expect(decision.candidate!.confidence).toBeLessThan(0.9)
  })

  it('does not accept Cartoon as Cartoons', () => {
    expect(decideMusicBrainzMatch('Cartoon', found('Cartoons')).status).toBe('NEEDS_REVIEW')
  })

  it('picks the same name even when MusicBrainz lists a longer one first', () => {
    const decision = decideMusicBrainzMatch('The Suitcase Junket', found('Suitcase', 'Suitcase Junket'))
    expect(decision).toMatchObject({ status: 'AUTO_MATCHED', candidate: { name: 'Suitcase Junket' } })
  })

  it.each([
    ['BB King', 'B.B. King'],
    ['REM', 'R.E.M.'],
    ['AC Newman', 'A.C. Newman'],
    ['Sigur Ros', 'Sigur Rós'],
    ['Guns N Roses', "Guns N' Roses"],
    ['Crosby Stills and Nash', 'Crosby, Stills & Nash'],
    ['B.B.  King', 'BB King'],
  ])('takes %s and %s as the same name', (ours, theirs) => {
    expect(musicBrainzNameConfidence(ours, theirs)).toBeGreaterThanOrEqual(0.9)
    expect(decideMusicBrainzMatch(ours, [{ id: 'mb', name: theirs }]).status).toBe('AUTO_MATCHED')
  })

  it.each([
    ['Jon Batiste', 'John Batiste'],
    ['Rev Tor Band', 'TOR BAND'],
    ['Them', 'The M'],
    ['Hot Chip', 'Hotch IP'],
    ['Black Star', 'Blackstar'],
    ['Day Glow', 'Dayglow'],
    ['Run DMC', 'Run-D.M.C.'],
    ['Ke$ha', 'Keha'],
    ['½', '12'],
    ['1 – 4', '14'],
    ['...', '...'],
    ['!!!', '???'],
  ])('does not take %s and %s as the same name', (ours, theirs) => {
    expect(musicBrainzNameConfidence(ours, theirs)).toBeLessThan(0.9)
  })

  it('sends a name matched only across punctuation to a person when another candidate is close', () => {
    const decision = decideMusicBrainzMatch('Mandy', found('M.A.N.D.Y.', 'Mandy Moore'))
    expect(decision).toMatchObject({ status: 'NEEDS_REVIEW', candidate: { name: 'M.A.N.D.Y.' } })
    expect(decision.note).toContain('punctuation')
  })

  it('accepts a name matched only across punctuation when the other candidates are clearly different', () => {
    expect(decideMusicBrainzMatch('BB King', found('B.B. King')).status).toBe('AUTO_MATCHED')
    expect(decideMusicBrainzMatch('BB King', found('Zyx', 'B.B. King', 'Wurlitzer')).status).toBe('AUTO_MATCHED')
  })

  it('still accepts an exactly matching name whatever else is close', () => {
    expect(decideMusicBrainzMatch('Mandy', found('Mandy', 'Mandy Moore')).status).toBe('AUTO_MATCHED')
  })

  it('does not match a scraper fragment to an act named with a number', () => {
    expect(decideMusicBrainzMatch('1 – 4', found('14')).status).not.toBe('AUTO_MATCHED')
  })

  it('counts a name that differs only in punctuation as sharing the name', () => {
    expect(decideMusicBrainzMatch('REM', found('R.E.M.', 'REM')).status).toBe('NEEDS_REVIEW')
  })

  it('finds no match when nothing is close', () => {
    expect(decideMusicBrainzMatch('Wurlitzer Brothers', found('Zyx'))).toMatchObject({ status: 'NO_MATCH', candidate: { name: 'Zyx' } })
  })

  it('finds no match when MusicBrainz returns nothing', () => {
    expect(decideMusicBrainzMatch('Wurlitzer Brothers', [])).toMatchObject({ status: 'NO_MATCH', candidate: null })
  })
})
