import { describe, expect, it } from 'vitest'
import { isKindAskedFor } from '../event-kinds'

// "For you" with a kind of event chosen in the filters keeps to that kind
const folk = { eventType: 'MUSIC', isMusic: true }
const game = { eventType: 'GAMES', isMusic: false }

describe('isKindAskedFor', () => {
  it.each([
    [{}, true, true],
    [{ musicOnly: true }, true, false],
    [{ nonMusicOnly: true }, false, true],
    [{ eventTypes: ['COMEDY'] }, false, false],
    [{ eventTypes: ['GAMES'], musicOnly: true }, false, true],
    [{ eventTypes: [], eventType: 'MUSIC' }, true, false],
  ])('%j', (filters, music, games) => {
    expect(isKindAskedFor(filters, folk)).toBe(music)
    expect(isKindAskedFor(filters, game)).toBe(games)
  })
})
