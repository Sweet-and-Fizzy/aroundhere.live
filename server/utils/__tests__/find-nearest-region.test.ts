import { describe, it, expect, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { findNearestRegion } from '../find-nearest-region'

const findMany = vi.fn(async (_args: { where: Record<string, unknown> }) => [
  { id: 'pv', name: 'the Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', centroidLat: 42.33, centroidLng: -72.63 },
])
const prisma = { region: { findMany } } as unknown as PrismaClient

describe('findNearestRegion', () => {
  it('only considers public regions for a visitor', async () => {
    await findNearestRegion(prisma, 42.3, -72.6)
    expect(findMany.mock.lastCall![0].where).toMatchObject({ isActive: true, isPublic: true })
  })

  it('considers hidden regions too when placing something, so a hidden city keeps its own', async () => {
    await findNearestRegion(prisma, 42.3, -72.6, { includeHidden: true })
    expect(findMany.mock.lastCall![0].where).not.toHaveProperty('isPublic')
    expect(findMany.mock.lastCall![0].where).toMatchObject({ isActive: true, slug: { not: 'other' } })
  })
})
