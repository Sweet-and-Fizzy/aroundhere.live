import { describe, it, expect, vi } from 'vitest'

const findUnique = vi.fn()
vi.mock('../../../utils/prisma', () => ({
  default: {
    $queryRaw: async () => [{ has_profile: false }],
    user: { findUnique },
    region: { findMany: async () => [] },
  },
}))
vi.mock('../../../utils/region-visibility', () => ({ regionAccess: async () => ({ region: {} }) }))
vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getUserSession', async () => ({ user: { id: 'u1' } }))
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const read = (await import('../preferences.get')).default as unknown as (event: unknown) => Promise<{ extraAreaIds: string[]; followedAreas: Array<{ id: string; name: string; slug: string }>; areaGetsMail: boolean; weeklyEmailReaches: boolean }>
const region = (over = {}) => ({ id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley', isActive: true, isPublic: true, ...over })

describe('whether the account’s area gets mail', () => {
  it('is true for an open, public area', async () => {
    findUnique.mockResolvedValue({ regionId: 'pv', region: region(), extraAreas: [] })
    expect((await read({})).areaGetsMail).toBe(true)
  })

  it('is false with no area, a hidden or retired area, or the holding area', async () => {
    for (const r of [null, region({ isPublic: false }), region({ isActive: false }), region({ slug: 'other' })]) {
      findUnique.mockResolvedValue({ regionId: r?.id ?? null, region: r, extraAreas: [] })
      expect((await read({})).areaGetsMail).toBe(false)
    }
  })

  it('lists the ids of the areas it also includes', async () => {
    findUnique.mockResolvedValue({ regionId: 'pv', region: region(), extraAreas: [{ region: region({ id: 'boston', name: 'Boston', slug: 'boston' }) }, { region: region({ id: 'nyc', name: 'Manhattan', slug: 'manhattan', isPublic: false }) }] })
    const read1 = await read({})
    expect(read1.extraAreaIds).toEqual(['boston', 'nyc'])
    // What its picks and emails do cover: never a hidden one
    expect(read1.followedAreas).toEqual([{ id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley' }, { id: 'boston', name: 'Boston', slug: 'boston' }])
    expect(read1).not.toHaveProperty('extraAreas')
  })

  it('asks the database for the flags it needs', async () => {
    findUnique.mockResolvedValue({ regionId: null, region: null, extraAreas: [] })
    await read({})
    expect(findUnique.mock.lastCall![0].select.region.select).toMatchObject({ isActive: true, isPublic: true, slug: true })
  })
  it('says the Wednesday email reaches a confirmed address, or one that has had it before', async () => {
    for (const [user, reaches] of [
      [{ emailVerified: true, lastRecommendationSent: null }, true],
      [{ emailVerified: false, lastRecommendationSent: new Date() }, true],
      [{ emailVerified: false, lastRecommendationSent: null }, false],
    ] as const) {
      findUnique.mockResolvedValue({ regionId: 'pv', region: region(), extraAreas: [], ...user })
      expect((await read({})).weeklyEmailReaches).toBe(reaches)
    }
  })

  it('does not return when the last Wednesday email went', async () => {
    findUnique.mockResolvedValue({ regionId: 'pv', region: region(), extraAreas: [], emailVerified: true, lastRecommendationSent: new Date() })
    expect(await read({})).not.toHaveProperty('lastRecommendationSent')
  })
})
