import { describe, it, expect } from 'vitest'
import { BEAT_SECONDS, beatLevels } from '../logoBeat'

const [KICK, SNARE] = [1, 4]

describe('the beat the logo plays', () => {
  it('gives each of the six stacks a level from the floor to full', () => {
    for (let t = 0; t < BEAT_SECONDS; t += 0.05) {
      const levels = beatLevels(t)
      expect(levels).toHaveLength(6)
      for (const level of levels) {
        expect(level).toBeGreaterThanOrEqual(0.12)
        expect(level).toBeLessThanOrEqual(1)
      }
    }
  })

  it('hits the kick on the first beat and the snare on the second, each falling away after', () => {
    expect(beatLevels(0)[KICK]).toBeCloseTo(1)
    expect(beatLevels(0.4)[KICK]).toBeLessThan(0.3)
    expect(beatLevels(0.5)[SNARE]).toBeCloseTo(1)
    expect(beatLevels(0.49)[SNARE]).toBeLessThan(0.7)
  })

  it('comes round to where it started', () => {
    beatLevels(BEAT_SECONDS + 1.3).forEach((level, i) => expect(level).toBeCloseTo(beatLevels(1.3)[i]!))
  })
})
