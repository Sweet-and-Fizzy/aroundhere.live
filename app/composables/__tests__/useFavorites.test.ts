import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, watch, type Ref } from 'vue'

const states = new Map<string, Ref<unknown>>()
const fetchMock = vi.fn()
vi.stubGlobal('ref', ref)
vi.stubGlobal('computed', computed)
vi.stubGlobal('watch', watch)
vi.stubGlobal('useUserSession', () => ({ loggedIn: ref(true) }))
vi.stubGlobal('useState', (key: string, init: () => unknown) => {
  if (!states.has(key)) states.set(key, ref(init()))
  return states.get(key)
})
vi.stubGlobal('$fetch', fetchMock)

const { useFavorites } = await import('../useFavorites')
const list = (genres: string[]) => ({ artists: [], venues: [], genres, eventTypes: [] })

beforeEach(() => {
  states.clear()
  fetchMock.mockReset()
})

describe('favorites fetched while one is being changed', () => {
  it('keeps the change when an older answer arrives after it', async () => {
    let answer: (v: unknown) => void = () => {}
    fetchMock.mockImplementationOnce(() => new Promise((r) => { answer = r })) // the slow list
      .mockResolvedValueOnce({}) // the change
      .mockResolvedValueOnce(list(['latin'])) // the list asked for again
    const f = useFavorites()
    const fetching = f.fetchFavorites()
    await f.toggleGenre('latin')
    answer(list([]))
    await fetching
    expect(f.favorites.value.genres).toEqual(['latin'])
  })

  it('lists a new one once when the list already has it', async () => {
    let added: (v: unknown) => void = () => {}
    fetchMock.mockImplementationOnce(() => new Promise((r) => { added = r })).mockResolvedValue(list(['latin']))
    const f = useFavorites()
    const adding = f.toggleGenre('latin')
    await f.fetchFavorites()
    added({})
    await adding
    expect(f.favorites.value.genres).toEqual(['latin'])
  })
})
