import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, type Ref } from 'vue'
import { useEvents } from '../useEvents'

// Answers are applied in the order the requests were made: an older request's
// answer never replaces a newer one's, whichever arrives first.

const store = new Map<string, Ref>()
vi.stubGlobal('useState', (key: string, init?: () => unknown) => {
  if (!store.has(key)) store.set(key, ref(init?.()))
  return store.get(key)
})

let pending: Array<{ url: string, resolve: (value: unknown) => void, reject: (error: Error) => void }> = []
vi.stubGlobal('$fetch', (url: string) => new Promise((resolve, reject) => pending.push({ url, resolve, reject })))

const listAnswer = (id: string, total = 1) => ({ events: [{ id }], pagination: { total, limit: 50, offset: 0, hasMore: false } })
const searchAnswer = (id: string) => ({ events: [{ id }], artists: [], venues: [], filteredCount: 1, totalCount: 7 })
const ids = (events: Ref<Array<{ id: string }>>) => events.value.map(e => e.id)

beforeEach(() => {
  store.clear()
  pending = []
})

describe('useEvents', () => {
  it('keeps the newer list when the older answer arrives last', async () => {
    const { events, pagination, loading, fetchEvents } = useEvents()
    const first = fetchEvents({ regions: ['in-the-berkshires'] })
    const second = fetchEvents({ regions: ['pioneer-valley'] })

    pending[1]!.resolve(listAnswer('valley', 121))
    await second
    expect(loading.value).toBe(false)
    pending[0]!.resolve(listAnswer('berkshires', 17))
    await first

    expect(ids(events)).toEqual(['valley'])
    expect(pagination.value.total).toBe(121)
  })

  it('stays loading until the newest request has answered', async () => {
    const { events, loading, fetchEvents } = useEvents()
    const first = fetchEvents({ regions: ['in-the-berkshires'] })
    const second = fetchEvents({ regions: ['pioneer-valley'] })
    pending[0]!.resolve(listAnswer('berkshires'))
    await first
    expect(loading.value).toBe(true)
    expect(ids(events)).toEqual([])
    pending[1]!.resolve(listAnswer('valley'))
    await second
    expect(loading.value).toBe(false)
    expect(ids(events)).toEqual(['valley'])
  })

  it('keeps a search when an older list answers after it, and a list when an older search does', async () => {
    const { events, searchTotalCount, fetchEvents, searchEvents } = useEvents()
    const list = fetchEvents({})
    const search = searchEvents({ q: 'jazz' })
    pending[1]!.resolve(searchAnswer('found'))
    await search
    pending[0]!.resolve(listAnswer('listed'))
    await list
    expect(ids(events)).toEqual(['found'])
    expect(searchTotalCount.value).toBe(7)

    const olderSearch = searchEvents({ q: 'folk' })
    const newerList = fetchEvents({})
    pending[3]!.resolve(listAnswer('listed'))
    await newerList
    pending[2]!.resolve(searchAnswer('late'))
    await olderSearch
    expect(ids(events)).toEqual(['listed'])
  })

  it('does not show an older request\'s failure over a newer answer', async () => {
    const { events, error, fetchEvents } = useEvents()
    const first = fetchEvents({ regions: ['a'] })
    const second = fetchEvents({ regions: ['b'] })
    pending[1]!.resolve(listAnswer('b'))
    await second
    pending[0]!.reject(new Error('down'))
    await first
    expect(error.value).toBeNull()
    expect(ids(events)).toEqual(['b'])
  })

  it('does not add an older "load more" page to a newer list', async () => {
    const { events, fetchEvents } = useEvents()
    const more = fetchEvents({ offset: 50 }, true)
    const fresh = fetchEvents({ regions: ['b'] })
    pending[1]!.resolve(listAnswer('b'))
    await fresh
    pending[0]!.resolve(listAnswer('page-two'))
    await more
    expect(ids(events)).toEqual(['b'])
  })
})
