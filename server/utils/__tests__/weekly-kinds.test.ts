import { describe, expect, it } from 'vitest'
import { otherKindsLine, splitByKind } from '../weekly-kinds'

const event = (id: string, eventType: string | null, isMusic: boolean | null) => ({ id, eventType, isMusic })
const band = event('band', 'MUSIC', true)
const comedy = event('comedy', 'COMEDY', false)
const play = event('play', 'THEATER', false)
const quiz = event('quiz', 'GAMES', false)
const odd = event('odd', 'OTHER', false)
const all = [quiz, band, comedy, play, odd]
const ids = (events: { id: string }[]) => events.map(e => e.id)

describe('splitByKind', () => {
  it('lists everything for someone who has chosen no kinds', () => {
    const { listed, others } = splitByKind(all, [])
    expect(ids(listed)).toEqual(ids(all))
    expect(others).toEqual([])
  })

  it('lists music and the kinds chosen, and counts the rest', () => {
    const { listed, others } = splitByKind([...all, event('quiz2', 'GAMES', false)], ['COMEDY'])
    expect(ids(listed)).toEqual(['band', 'comedy'])
    expect(others).toEqual([{ type: 'GAMES', count: 2 }, { type: 'THEATER', count: 1 }, { type: 'OTHER', count: 1 }])
  })

  it('keeps music for someone who chose only something else, and only music for someone who chose only that', () => {
    expect(ids(splitByKind([band, comedy], ['COMEDY']).listed)).toEqual(['band', 'comedy'])
    expect(ids(splitByKind([band, comedy], ['MUSIC']).listed)).toEqual(['band'])
  })

  it('counts any music event as music, whatever its kind, and one nobody has classified', () => {
    const openMic = event('mic', 'OPEN_MIC', true)
    const unknown = event('unknown', null, null)
    expect(ids(splitByKind([openMic, unknown], ['COMEDY']).listed)).toEqual(['mic', 'unknown'])
  })

  it('counts an event known not to be music, with no kind, among the others', () => {
    expect(splitByKind([event('x', null, false)], ['COMEDY']).others).toEqual([{ type: 'OTHER', count: 1 }])
  })
})

describe('otherKindsLine', () => {
  const week = { areaSlug: 'pioneer-valley', from: '2026-12-23', to: '2026-12-30' }

  it('says how many of each, with a link to them on the site', () => {
    expect(otherKindsLine([{ type: 'GAMES', count: 2 }, { type: 'THEATER', count: 1 }], week)).toEqual({
      text: 'Also this week: Games (2), Theater (1).',
      path: '/?regions=pioneer-valley&types=GAMES%2CTHEATER&dateStart=2026-12-23&dateEnd=2026-12-30',
    })
  })

  it('links to the ones called Other too', () => {
    expect(otherKindsLine([{ type: 'GAMES', count: 2 }, { type: 'OTHER', count: 3 }], week)).toEqual({
      text: 'Also this week: Games (2), Other (3).',
      path: '/?regions=pioneer-valley&types=GAMES%2COTHER&dateStart=2026-12-23&dateEnd=2026-12-30',
    })
  })

  it('is nothing when there are no others', () => {
    expect(otherKindsLine([], week)).toBeNull()
  })
})
