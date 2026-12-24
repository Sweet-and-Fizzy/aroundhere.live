import { describe, it, expect, vi } from 'vitest'
import { useCurrentRegion } from '../useCurrentRegion'

const boston = { id: 'r2', name: 'Boston', slug: 'boston' }
vi.stubGlobal('useRuntimeConfig', () => ({ public: { regionName: 'Western Massachusetts' } }))

describe('the visitor\'s area', () => {
  it('is nothing, with the site\'s default name, until it is set', () => {
    useCurrentRegion().setRegion(null)
    const { region, regionName, regionSlug, loaded } = useCurrentRegion()
    expect(region.value).toBeNull()
    expect(regionName.value).toBe('Western Massachusetts')
    expect(regionSlug.value).toBeNull()
    expect(loaded.value).toBe(false)
  })

  it('is set outright, and is shared by everything that reads it', () => {
    useCurrentRegion().setRegion(boston)
    const { region, regionName, regionSlug, loaded } = useCurrentRegion()
    expect(region.value).toEqual(boston)
    expect(regionName.value).toBe('Boston')
    expect(regionSlug.value).toBe('boston')
    expect(loaded.value).toBe(true)
  })
})
