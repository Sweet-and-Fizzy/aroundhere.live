import { expect, it } from 'vitest'
import { soonestShowFirst } from '../soonest-show'

const artist = (name: string, days: number[], tried = false) => ({
  name, tried, eventArtists: days.map(day => ({ event: { startsAt: new Date(Date.UTC(2027, 0, day)) } })),
})
const order = (artists: ReturnType<typeof artist>[]) => soonestShowFirst(artists, a => a.tried).map(a => a.name)

it('goes by each artist’s soonest show, whatever order their shows are in', () => {
  expect(order([artist('Tenth', [10]), artist('Second', [20, 2]), artist('Fifth', [5, 6])])).toEqual(['Second', 'Fifth', 'Tenth'])
})

it('keeps the order given for artists on the same day', () => {
  expect(order([artist('A', [3]), artist('B', [3])])).toEqual(['A', 'B'])
})

it('leaves artists already tried last and in the order given, so ones that keep failing hold up nobody', () => {
  expect(order([artist('New', [9]), artist('Tried Long Ago', [8], true), artist('Tried Lately', [1], true)])).toEqual(['New', 'Tried Long Ago', 'Tried Lately'])
})
