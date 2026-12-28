import { describe, it, expect, vi, beforeEach } from 'vitest'

const venueFindFirst = vi.fn()
const eventFindMany = vi.fn()

vi.mock('../../../utils/prisma', () => ({ default: { venue: { findFirst: venueFindFirst }, event: { findMany: eventFindMany, count: async () => 0 } } }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getRouterParam', () => 'iron-horse')
vi.stubGlobal('setHeader', vi.fn())
vi.stubGlobal('getUserSession', async () => ({ user: { id: 'admin1', role: 'ADMIN' } }))

const handler = (await import('../[slug].get')).default as unknown as (event: unknown) => Promise<{ calendarFeed: boolean, venue: { region: Record<string, unknown> } }>

function venue(isActive: boolean, isPublic: boolean) {
  return { id: 'v1', name: 'The Iron Horse', slug: 'iron-horse', isActive, region: { id: 'r1', name: 'Pioneer Valley', slug: 'pioneer-valley', isPublic } }
}

beforeEach(() => {
  vi.clearAllMocks()
  eventFindMany.mockResolvedValue([])
})

describe('whether a venue page offers a calendar to subscribe to', () => {
  it.each([true, false])('says nothing else about the area (open: %s)', async (isPublic) => {
    venueFindFirst.mockResolvedValue(venue(true, isPublic))
    expect((await handler({})).venue.region).toEqual({ id: 'r1', name: 'Pioneer Valley', slug: 'pioneer-valley' })
  })

  it('does for an active venue in an area open to everyone', async () => {
    venueFindFirst.mockResolvedValue(venue(true, true))
    expect((await handler({})).calendarFeed).toBe(true)
  })

  it('does not for an inactive venue', async () => {
    venueFindFirst.mockResolvedValue(venue(false, true))
    expect((await handler({})).calendarFeed).toBe(false)
  })

  it('does not for a venue in an area that is not open, even for someone who can see the page', async () => {
    venueFindFirst.mockResolvedValue(venue(true, false))
    expect((await handler({})).calendarFeed).toBe(false)
  })
})
