import { describe, expect, it } from 'vitest'
import { lizardLoungeConfig } from '../venues/lizard-lounge'

describe('Lizard Lounge', () => {
  it('leaves out the notices for nights with nothing on', () => {
    const skip = lizardLoungeConfig.skipTitle!
    expect(skip.test('No Event Tonight-Check Our Calendar For Upcoming Events')).toBe(true)
    expect(skip.test('Lizard Lounge Poetry Jam-Regie Gibson')).toBe(false)
  })
})
