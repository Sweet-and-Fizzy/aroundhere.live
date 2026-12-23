import { describe, it, expect, vi } from 'vitest'

const findUnique = vi.fn(async (): Promise<unknown> => null)
const venueFindMany = vi.fn(async () => [])
const eventFindMany = vi.fn()
const eventUpdateMany = vi.fn()
const getUserSession = vi.fn()

vi.mock('../../../../utils/prisma', () => ({
  default: {
    regionTown: { findUnique, update: vi.fn() },
    region: { findUnique },
    venue: { findMany: venueFindMany, updateMany: vi.fn() },
    event: { findMany: eventFindMany, updateMany: eventUpdateMany },
    $transaction: vi.fn(async () => []),
  },
}))
vi.mock('../../../../services/regions/store', () => ({ createPrismaRegionStore: () => ({ recomputeRegionStats: vi.fn() }) }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getRouterParam', () => 't1')
vi.stubGlobal('readBody', async () => ({ regionId: 'r1' }))
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const moveTown = (await import('../[id].patch')).default as unknown as (event: unknown) => Promise<unknown>

describe('moving a town to another region', () => {
  // It can move venues across the hidden/public line, so it is an admin's call
  it.each(['MODERATOR', 'USER', undefined])('refuses role %s before reading anything', async (role) => {
    getUserSession.mockResolvedValue(role ? { user: { id: 'u', role } } : {})
    await expect(moveTown({})).rejects.toMatchObject({ statusCode: 403 })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('lets an admin through to the lookup', async () => {
    getUserSession.mockResolvedValue({ user: { id: 'a', role: 'ADMIN' } })
    await expect(moveTown({})).rejects.toMatchObject({ statusCode: 404 })
    expect(findUnique).toHaveBeenCalled()
  })

  it('moves events held at a named place in that town, not only events at venues', async () => {
    getUserSession.mockResolvedValue({ user: { id: 'a', role: 'ADMIN' } })
    findUnique
      .mockResolvedValueOnce({ id: 't1', townKey: 'holyoke|ma', regionId: 'old' })
      .mockResolvedValueOnce({ id: 'r1', slug: 'new-region' })
    eventFindMany.mockResolvedValue([
      { id: 'e1', locationCity: 'Holyoke', locationState: 'MA' },
      { id: 'e2', locationCity: 'Chicopee', locationState: 'MA' },
    ])

    await moveTown({})

    expect(eventFindMany.mock.lastCall![0].where).toMatchObject({ venueId: null, regionId: 'old' })
    expect(eventUpdateMany).toHaveBeenCalledWith({ where: { id: { in: ['e1'] } }, data: { regionId: 'r1' } })
  })
})
