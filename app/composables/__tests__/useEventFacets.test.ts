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
})
