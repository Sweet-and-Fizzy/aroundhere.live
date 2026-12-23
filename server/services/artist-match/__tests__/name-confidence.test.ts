import { describe, it, expect } from 'vitest'
import { nameConfidence } from '../name-confidence'

const AUTO_MATCH = 0.9

describe('nameConfidence', () => {
  it.each([
    ['ALTAN', 'Altan'],
    ['Elias Acuna', 'Elias Acuña'],
    ['Suitcase Junket', 'The Suitcase Junket'],
    ['Kathleen Parks Band', 'Kathleen Parks'],
    ['Daniel Lanois Trio', 'Daniel Lanois'],
    ["Wildcat O’Halloran", "Wildcat O'Halloran Band"],
    ['Weaver and Friends', 'Weaver & Friends'],
    ['The Band', 'The Band'],
  ])('auto-matches %s to %s', (ours, spotify) => {
    expect(nameConfidence(ours, spotify)).toBeGreaterThanOrEqual(AUTO_MATCH)
  })

  it.each([
    ['Jenn', 'JENNIE'],
    ['12)', 'D12'],
    ['Altar', 'Altare'],
    ['Toni Hall', 'Toni Halliday'],
    ['Madison Humel', 'Madison Hu'],
    ['Jordan Jensen', 'Jordan Jansen'],
    ['Great Groove Theory', 'Groove Theory'],
    ['北京', '東京'],
    ['The Band', 'The Trio'],
  ])('does not auto-match %s to %s', (ours, spotify) => {
    expect(nameConfidence(ours, spotify)).toBeLessThan(AUTO_MATCH)
  })

  it('keeps near misses high enough to be reviewed', () => {
    expect(nameConfidence('Jordan Jensen', 'Jordan Jansen')).toBeGreaterThanOrEqual(0.5)
  })
})
