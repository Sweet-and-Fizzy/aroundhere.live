import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { useLocationFilter } from '../useLocationFilter'

const areas = ref([{ id: 'r2', name: 'Boston', slug: 'boston' }])
vi.stubGlobal('useCurrentRegion', () => ({ regionName: ref('the area') }))
vi.stubGlobal('useArea', () => ({ areas }))

const label = (regions: string[], regionNames: Record<string, string> = {}) =>
  useLocationFilter(ref([]), ref({ regionNames }), ref(regions), ref([]), ref([])).locationSummary.value

describe('the Location label for a selected area', () => {
  it('is the area\'s name, from the counts or from the visitor\'s list', () => {
    expect(label(['pioneer-valley'], { 'pioneer-valley': 'Pioneer Valley' })).toContain('Pioneer Valley')
    expect(label(['boston'])).toContain('Boston')
  })

  it('never shows the slug of an area with no name to show, which could be a hidden one', () => {
    expect(label(['nyc'])).toBe('Area')
    expect(label(['nyc', 'upstate'])).toBe('Area and Area')
    expect(label(['nyc', 'upstate', 'elsewhere'])).toBe('Area and 2 more')
  })
})
