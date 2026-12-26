import { describe, it, expect, beforeEach, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { useEventFacets } from '../useEventFacets'
import type { EventFilters } from '../useEvents'

let pending: Array<{ params: Record<string, string>, resolve: (value: unknown) => void, reject: (error: Error) => void }> = []
vi.stubGlobal('$fetch', (_url: string, opts: { params: Record<string, string> }) =>
  new Promise((resolve, reject) => pending.push({ params: opts.params, resolve, reject })))

const counts = (musicCount: number) => ({ venueCounts: {}, genreCounts: {}, typeCounts: {}, cityCounts: {}, cityRegions: {}, musicCount, nonMusicCount: 0 })
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  pending = []
})

describe('the filter counts', () => {
  it('are asked for with the filters behind the events on screen', async () => {
    const filters = ref<EventFilters>({ regions: ['pioneer-valley'], genres: ['folk'], musicOnly: false })
    useEventFacets(filters)
    expect(pending[0]!.params).toEqual({ regions: 'pioneer-valley', genres: 'folk', musicOnly: 'false' })
  })

  it('keep the newer answer when the older one arrives last', async () => {
    const filters = ref<EventFilters>({ regions: ['in-the-berkshires'] })
    const { facets } = useEventFacets(filters)
    filters.value = { regions: ['pioneer-valley'] }
    await nextTick()
    expect(pending.length).toBe(2)

    pending[1]!.resolve(counts(121))
    await flush()
    pending[0]!.resolve(counts(17))
    await flush()

    expect(facets.value?.musicCount).toBe(121)
  })

  it('keep what they had when a request fails', async () => {
    const filters = ref<EventFilters>({})
    const { facets } = useEventFacets(filters)
    pending[0]!.resolve(counts(5))
    await flush()
    filters.value = { genres: ['folk'] }
    await nextTick()
    pending[1]!.reject(new Error('down'))
    await flush()
    expect(facets.value?.musicCount).toBe(5)
  })

  it('are all nothing, without asking, when the place chosen holds no venues', async () => {
    const filters = ref<EventFilters>({ venueIds: ['h1'] })
    const { facets } = useEventFacets(filters)
    pending[0]!.resolve({ ...counts(5), venueCounts: { h1: 5 } })
    await flush()
    filters.value = { nowhere: true }
    await nextTick()
    expect(pending.length).toBe(1)
    expect(facets.value).toMatchObject({ venueCounts: {}, cityCounts: {}, musicCount: 0, nonMusicCount: 0 })
  })

  it('stay nothing when an older answer arrives after the place became nowhere', async () => {
    const filters = ref<EventFilters>({ venueIds: ['h1'] })
    const { facets } = useEventFacets(filters)
    filters.value = { nowhere: true }
    await nextTick()
    pending[0]!.resolve({ ...counts(5), venueCounts: { h1: 5 } })
    await flush()
    expect(facets.value?.venueCounts).toEqual({})
  })

  it('carry the map area the list is narrowed to', async () => {
    useEventFacets(ref<EventFilters>({ mapBounds: '42,-73,43,-72', venueIds: ['v1'] }))
    expect(pending[0]!.params).toEqual({ mapBounds: '42,-73,43,-72', venueIds: 'v1' })
    useEventFacets(ref<EventFilters>({ mapNear: '42.3,-72.6,10' }))
    expect(pending[1]!.params).toEqual({ mapNear: '42.3,-72.6,10' })
  })

  it('follow the place becoming nowhere, and somewhere again, when nothing sent to the server changed', async () => {
    // The same map area throughout: only whether it holds any venues changes
    const filters = ref<EventFilters>({ mapBounds: '42,-73,43,-72' })
    const { facets } = useEventFacets(filters)
    pending[0]!.resolve({ ...counts(5), venueCounts: { h1: 5 } })
    await flush()
    expect(facets.value?.musicCount).toBe(5)

    filters.value = { mapBounds: '42,-73,43,-72', nowhere: true }
    await nextTick()
    expect(pending.length).toBe(1)
    expect(facets.value).toMatchObject({ venueCounts: {}, musicCount: 0 })

    filters.value = { mapBounds: '42,-73,43,-72' }
    await nextTick()
    expect(pending.length).toBe(2)
    pending[1]!.resolve({ ...counts(7), venueCounts: { h1: 7 } })
    await flush()
    expect(facets.value?.musicCount).toBe(7)
  })

  it('ask for nothing and count nothing if the map area would not be sent', async () => {
    const filters = ref<EventFilters>({ mapNarrows: true, musicOnly: false })
    const { facets } = useEventFacets(filters)
    await nextTick()
    expect(pending.length).toBe(0)
    expect(facets.value).toMatchObject({ venueCounts: {}, musicCount: 0 })
  })
})
