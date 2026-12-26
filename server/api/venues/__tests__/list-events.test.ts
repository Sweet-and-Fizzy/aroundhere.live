import { describe, it, expect, vi, beforeEach } from 'vitest'

// The venues page says how many events each venue has coming up and what the
// next one is, and links to the home page filtered to the venue. Both use the
// home list's rules, so the number matches what that link shows.

const venueFindMany = vi.fn()
const venueCount = vi.fn()
const prismaFake = { venue: { findMany: venueFindMany, count: venueCount } }
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))

let seesHidden = false
vi.mock('../../../utils/region-visibility', async importOriginal => ({
  ...(await importOriginal<object>()),
  regionAccess: async () => ({ seesHidden, venue: seesHidden ? {} : { region: { isPublic: true } } }),
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getQuery', () => ({}))

type Handler = (event: unknown) => Promise<{ venues: unknown[] }>
const listVenues = (await import('../index.get')).default as unknown as Handler

interface Args {
  include: {
    _count: { select: { events: { where: { AND: Record<string, unknown>[] } } } }
    events: { where: { AND: Record<string, unknown>[] }, orderBy: unknown, take: number, select: Record<string, boolean> }
  }
}
const args = () => venueFindMany.mock.calls[0]![0] as Args

beforeEach(() => {
  vi.clearAllMocks()
  seesHidden = false
  venueFindMany.mockResolvedValue([])
  venueCount.mockResolvedValue(0)
})

describe('venue list event counts', () => {
  it('counts only events the home list would show', async () => {
    await listVenues({})
    const conditions = args().include._count.select.events.where.AND
    expect(conditions).toContainEqual({ reviewStatus: 'APPROVED' })
    expect(conditions).toContainEqual({ isCancelled: false })
    expect(conditions).toContainEqual(expect.objectContaining({ isMusic: { not: null } }))
  })

  it('gives the next such event with the same rules', async () => {
    await listVenues({})
    const { events, _count } = args().include
    expect(events.where).toEqual(_count.select.events.where)
    expect(events.take).toBe(1)
    expect(events.orderBy).toEqual({ startsAt: 'asc' })
    expect(events.select).toEqual({ title: true, startsAt: true })
  })

  it('leaves out events in hidden areas for a visitor who cannot see them', async () => {
    await listVenues({})
    expect(args().include._count.select.events.where.AND).toContainEqual({ region: { isPublic: true } })
    vi.clearAllMocks()
    venueFindMany.mockResolvedValue([])
    seesHidden = true
    await listVenues({})
    expect(args().include._count.select.events.where.AND).not.toContainEqual({ region: { isPublic: true } })
  })
})
