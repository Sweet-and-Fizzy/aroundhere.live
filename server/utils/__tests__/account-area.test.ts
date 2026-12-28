import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { HOLDING_REGION_SLUG } from '../geo'
import { accountArea, accountAreas, areasOf, needsAreaStep, chatArea, usableArea, usableAreaIds } from '../account-area'

const pv = { id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', isActive: true, isPublic: true }

const userFindUnique = vi.fn()
const regionFindFirst = vi.fn()
const prisma = { user: { findUnique: userFindUnique }, region: { findFirst: regionFindFirst } } as unknown as PrismaClient

beforeEach(() => {
  vi.resetAllMocks()
})

describe('usableArea', () => {
  it('is the region when it is active, public and not the holding region', () => {
    expect(usableArea(pv)).toBe(pv)
  })

  it('is nothing for an account with no region', () => {
    expect(usableArea(null)).toBeNull()
    expect(usableArea(undefined)).toBeNull()
  })

  it('is nothing for a hidden region', () => {
    expect(usableArea({ ...pv, isPublic: false })).toBeNull()
  })

  it('is nothing for a retired region', () => {
    expect(usableArea({ ...pv, isActive: false })).toBeNull()
  })

  it('is nothing for the holding region, even if it were made public', () => {
    expect(usableArea({ ...pv, slug: HOLDING_REGION_SLUG })).toBeNull()
  })
})

describe('areasOf', () => {
  const boston = { ...pv, id: 'boston', name: 'Boston', slug: 'boston' }
  const brooklyn = { ...pv, id: 'brooklyn', name: 'Brooklyn', slug: 'brooklyn' }
  const follows = (...regions: Array<typeof pv>) => ({ region: pv, extraAreas: regions.map(region => ({ region })) })

  it("is the account's own area, then the others it follows", () => {
    expect(areasOf(follows(boston, brooklyn)).map(area => area.id)).toEqual(['pv', 'boston', 'brooklyn'])
  })

  it('leaves out one that is hidden, retired or the holding region', () => {
    const areas = areasOf(follows({ ...boston, isPublic: false }, { ...brooklyn, isActive: false }, { ...boston, id: 'other', slug: HOLDING_REGION_SLUG }))
    expect(areas.map(area => area.id)).toEqual(['pv'])
  })

  it('names its own area once', () => {
    expect(areasOf(follows(pv, boston)).map(area => area.id)).toEqual(['pv', 'boston'])
  })

  it('is empty without a usable area of its own, whatever else it follows', () => {
    expect(areasOf({ ...follows(boston), region: null })).toEqual([])
    expect(areasOf({ ...follows(boston), region: { ...pv, isPublic: false } })).toEqual([])
    expect(areasOf(null)).toEqual([])
  })
})

describe('accountAreas', () => {
  it('reads the areas of one account', async () => {
    userFindUnique.mockResolvedValue({ region: pv, extraAreas: [{ region: { ...pv, id: 'boston', slug: 'boston' } }] })
    expect((await accountAreas(prisma, 'u1')).map(area => area.id)).toEqual(['pv', 'boston'])
    expect(userFindUnique.mock.lastCall![0].where).toEqual({ id: 'u1' })
  })
})

describe('accountArea', () => {
  it("returns the account's area", async () => {
    userFindUnique.mockResolvedValue({ region: pv })
    expect(await accountArea(prisma, 'u1')).toEqual(pv)
    expect(userFindUnique.mock.lastCall![0].where).toEqual({ id: 'u1' })
  })

  it('returns nothing when the account points at a hidden region', async () => {
    userFindUnique.mockResolvedValue({ region: { ...pv, isPublic: false } })
    expect(await accountArea(prisma, 'u1')).toBeNull()
  })

  it('returns nothing for an account that no longer exists', async () => {
    userFindUnique.mockResolvedValue(null)
    expect(await accountArea(prisma, 'gone')).toBeNull()
  })
})

describe('needsAreaStep', () => {
  it('is needed when the account has no region, without a lookup', async () => {
    expect(await needsAreaStep(prisma, { regionId: null, role: 'USER' })).toBe(true)
    expect(regionFindFirst).not.toHaveBeenCalled()
  })

  it('is not needed when the region is one the person may choose', async () => {
    regionFindFirst.mockResolvedValue({ id: 'pv' })
    expect(await needsAreaStep(prisma, { regionId: 'pv', role: 'USER' })).toBe(false)
    expect(regionFindFirst.mock.lastCall![0].where).toEqual({
      id: 'pv',
      isActive: true,
      slug: { not: HOLDING_REGION_SLUG },
      isPublic: true,
    })
  })

  it('is needed when the region is hidden, retired or the holding region', async () => {
    regionFindFirst.mockResolvedValue(null)
    expect(await needsAreaStep(prisma, { regionId: 'hidden', role: 'USER' })).toBe(true)
  })

  it('lets an admin or moderator keep a hidden region they are building', async () => {
    regionFindFirst.mockResolvedValue({ id: 'boston' })
    expect(await needsAreaStep(prisma, { regionId: 'boston', role: 'ADMIN' })).toBe(false)
    expect(regionFindFirst.mock.lastCall![0].where).toEqual({
      id: 'boston',
      isActive: true,
      slug: { not: HOLDING_REGION_SLUG },
    })
  })
})

describe('chatArea', () => {
  const pageWhere = { slug: 'hartford', isActive: true, isPublic: true, NOT: { slug: HOLDING_REGION_SLUG } }
  const hartford = { ...pv, id: 'ct', slug: 'hartford', name: 'Hartford' }

  it("uses the account's own area for someone signed in, whatever the page says", async () => {
    userFindUnique.mockResolvedValue({ region: pv })
    regionFindFirst.mockResolvedValue(hartford)
    expect(await chatArea(prisma, { userId: 'u1', role: 'USER' }, 'hartford')).toEqual(pv)
    expect(regionFindFirst).not.toHaveBeenCalled()
  })

  it('gives a signed-in account with no usable area none, so it is asked to choose', async () => {
    userFindUnique.mockResolvedValue({ region: { ...pv, isPublic: false } })
    regionFindFirst.mockResolvedValue(hartford)
    expect(await chatArea(prisma, { userId: 'u1', role: 'USER' }, 'hartford')).toBeNull()
    expect(regionFindFirst).not.toHaveBeenCalled()
  })

  it('uses the area on the page for a visitor who is not signed in', async () => {
    regionFindFirst.mockResolvedValue(hartford)
    expect(await chatArea(prisma, {}, 'hartford')).toEqual(hartford)
    expect(regionFindFirst.mock.lastCall![0].where).toEqual(pageWhere)
    expect(userFindUnique).not.toHaveBeenCalled()
  })

  it('is nothing for a visitor when the page names no area, or a hidden or unknown one', async () => {
    regionFindFirst.mockResolvedValue(null)
    expect(await chatArea(prisma, {}, undefined)).toBeNull()
    expect(await chatArea(prisma, {}, 42)).toBeNull()
    expect(await chatArea(prisma, {}, 'boston')).toBeNull()
  })

  it.each(['ADMIN', 'MODERATOR'])('falls back to the public area on the page for a %s whose account points at a hidden region', async (role) => {
    userFindUnique.mockResolvedValue({ region: { ...pv, id: 'boston', slug: 'boston', isPublic: false } })
    regionFindFirst.mockResolvedValue(hartford)
    expect(await chatArea(prisma, { userId: 'a1', role }, 'hartford')).toEqual(hartford)
    expect(regionFindFirst.mock.lastCall![0].where).toEqual(pageWhere)
  })
})

describe('chatArea for an admin or moderator with nowhere on the page', () => {
  const first = { ...pv, id: 'first', slug: 'first-area', name: 'First Area' }

  it.each([undefined, 'boston'])('falls back to the default public area when the page names %s', async (pageSlug) => {
    userFindUnique.mockResolvedValue({ region: null })
    regionFindFirst.mockImplementation(async (args: { where: { slug?: unknown }; orderBy?: unknown }) => (args.orderBy ? first : null))
    expect(await chatArea(prisma, { userId: 'a1', role: 'ADMIN' }, pageSlug)).toEqual(first)
    const fallback = regionFindFirst.mock.lastCall![0]
    expect(fallback.where).toEqual({ isActive: true, isPublic: true, slug: { not: HOLDING_REGION_SLUG } })
    expect(fallback.orderBy).toEqual({ createdAt: 'asc' })
  })

  it('does not fall back for anyone else', async () => {
    userFindUnique.mockResolvedValue({ region: null })
    regionFindFirst.mockResolvedValue(first)
    expect(await chatArea(prisma, { userId: 'u1', role: 'USER' }, undefined)).toBeNull()
    expect(await chatArea(prisma, {}, undefined)).toBeNull()
    expect(regionFindFirst).not.toHaveBeenCalled()
  })
})

describe('usableAreaIds', () => {
  const regionFindMany = vi.fn()
  const withMany = { region: { findMany: regionFindMany } } as unknown as PrismaClient
  const usable = { isActive: true, isPublic: true, slug: { not: HOLDING_REGION_SLUG } }

  it('keeps only usable areas among the slugs named', async () => {
    regionFindMany.mockResolvedValue([{ id: 'pv' }])
    expect(await usableAreaIds(withMany, { slugs: ['pioneer-valley', 'boston'] })).toEqual(['pv'])
    expect(regionFindMany.mock.lastCall![0].where).toEqual({ AND: [usable, { slug: { in: ['pioneer-valley', 'boston'] } }] })
  })

  it('checks a region named by id the same way', async () => {
    regionFindMany.mockResolvedValue([])
    expect(await usableAreaIds(withMany, { id: 'hidden' })).toEqual([])
    expect(regionFindMany.mock.lastCall![0].where).toEqual({ AND: [usable, { id: 'hidden' }] })
  })

  it('finds nothing, without a lookup, when no region is named', async () => {
    regionFindMany.mockClear()
    expect(await usableAreaIds(withMany, { slugs: [] })).toEqual([])
    expect(regionFindMany).not.toHaveBeenCalled()
  })
})
