// The beat the logo's bars play: four bars at 120 beats a minute, round and round.
// Each stack is one part, left to right. A bar is 16 steps, 0 silent and 9 loudest.
// Hits jump up and fall away, as on a sound meter.
const PARTS = [
  { fall: 0.16, bars: ['0050070000500700', '0050070000500700', '0050070000500700', '0050070005070907'] }, // guitar
  { fall: 0.24, bars: ['9000000090600000', '9000000090600000', '9000000090600000', '9000009090000000'] }, // kick
  { fall: 0.20, bars: ['7007000060070050', '7007000060070050', '5005000070070050', '7007000060507000'] }, // bass
  { fall: 0.09, bars: ['6040604060406070', '6040604060406070', '6040604060406070', '6040604064646464'] }, // hi-hat
  { fall: 0.22, bars: ['0000900200009000', '0000900200009003', '0000900200009000', '0000900200709979'] }, // snare
  { fall: 0.42, bars: ['8000000600000000', '0000700000050000', '8000000600000000', '0000700000900000'] }, // keys
]

const STEP_SECONDS = 0.125
// The bars never go quite dark
const FLOOR = 0.12

const HITS = PARTS.map(({ fall, bars }) => ({
  fall,
  hits: [...bars.join('')].map((loud, step) => ({ at: step * STEP_SECONDS, loud: Number(loud) / 9 })).filter(hit => hit.loud > 0),
}))

/** How long the beat is before it comes round again. */
export const BEAT_SECONDS = PARTS[0]!.bars.join('').length * STEP_SECONDS

/** How full each stack is, 0 to 1, this many seconds in. */
export function beatLevels(seconds: number): number[] {
  return HITS.map(({ fall, hits }) => hits.reduce((level, { at, loud }) => {
    // Since it was last hit, which may be before the beat came round
    const ago = (((seconds - at) % BEAT_SECONDS) + BEAT_SECONDS) % BEAT_SECONDS
    return Math.max(level, loud * Math.exp(-ago / fall))
  }, FLOOR))
}
