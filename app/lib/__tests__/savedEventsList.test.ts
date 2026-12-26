import { describe, it, expect } from 'vitest'
import { savedEventsList, type SavedPage } from '../savedEventsList'

type Ev = { id: string }

function deferred() {
  let resolve!: (page: SavedPage<Ev>) => void
  let reject!: (e: Error) => void
  const promise = new Promise<SavedPage<Ev>>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const page = (ids: string[], hasMore = false): SavedPage<Ev> => ({ events: ids.map(id => ({ id })), pagination: { hasMore } })

describe('savedEventsList', () => {
  it('counts as loading before the first load, so it never claims nothing is saved', () => {
    const list = savedEventsList<Ev>(() => new Promise(() => {}))
    expect(list.loading.value).toBe(true)
  })

  it('shows the latest choice even when an earlier one fails late', async () => {
    const going = deferred()
    const all = deferred()
    const list = savedEventsList<Ev>(choice => choice === 'going' ? going.promise : all.promise)
    const first = list.load('going', 0)
    const second = list.load('all', 0)
    all.resolve(page(['a', 'b']))
    await second
    going.reject(new Error('network'))
    await first
    expect(list.failed.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.events.value.map(e => e.id)).toEqual(['a', 'b'])
  })

  it('stays loading while the latest choice is still on its way', async () => {
    const going = deferred()
    const all = deferred()
    const list = savedEventsList<Ev>(choice => choice === 'going' ? going.promise : all.promise)
    const first = list.load('going', 0)
    void list.load('all', 0)
    going.resolve(page(['g'], true))
    await first
    expect(list.loading.value).toBe(true)
    expect(list.events.value).toEqual([])
    expect(list.hasMore.value).toBe(false)
  })

  it('adds the next page to the list', async () => {
    const list = savedEventsList<Ev>((_c, offset) => Promise.resolve(offset === 0 ? page(['a'], true) : page(['b'])))
    await list.load('all', 0)
    await list.load('all', 1)
    expect(list.events.value.map(e => e.id)).toEqual(['a', 'b'])
    expect(list.hasMore.value).toBe(false)
  })

  it('says so when the latest load fails', async () => {
    const list = savedEventsList<Ev>(() => Promise.reject(new Error('down')))
    await list.load('all', 0)
    expect(list.failed.value).toBe(true)
    expect(list.loading.value).toBe(false)
  })
})
