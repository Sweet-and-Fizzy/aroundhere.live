import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { upcomingListedEvents } from '../../../utils/event-query'

const venueFindFirst = vi.fn()
const eventFindMany = vi.fn()
const eventCount = vi.fn()
let role: string | undefined

vi.mock('../../../utils/prisma', () => ({ default: { venue: { findFirst: venueFindFirst }, event: { findMany: eventFindMany, count: eventCount } } }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getRouterParam', () => 'iron-horse')
vi.stubGlobal('setHeader', vi.fn())
vi.stubGlobal('getUserSession', async () => ({ user: role ? { id: 'u1', role } : undefined }))

const handler = (await import('../[slug].get')).default as unknown as (event: unknown) => Promise<{ events: unknown[], eventCount: number }>

const NOW = new Date('2027-01-10T15:00:00Z')

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  role = undefined
  venueFindFirst.mockResolvedValue({ id: 'v1', name: 'The Iron Horse', slug: 'iron-horse', isActive: true, region: { id: 'r1', name: 'Pioneer Valley', slug: 'pioneer-valley', isPublic: true } })
  eventFindMany.mockResolvedValue([])
  eventCount.mockResolvedValue(0)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the events a venue page lists', () => {
  it('are the ones the venues list counts for it', async () => {
    await handler({})
    expect(eventFindMany.mock.calls[0]![0].where).toEqual({ ...upcomingListedEvents(false, NOW), venueId: 'v1' })
  })

  it('include hidden areas for staff, as the venues list does', async () => {
    role = 'ADMIN'
    await handler({})
    expect(eventFindMany.mock.calls[0]![0].where).toEqual({ ...upcomingListedEvents(true, NOW), venueId: 'v1' })
  })

  it('come with a count of all of them, past the ones sent', async () => {
    eventCount.mockResolvedValue(73)
    const result = await handler({})
    expect(result.eventCount).toBe(73)
    expect(eventCount.mock.calls[0]![0].where).toEqual({ ...upcomingListedEvents(false, NOW), venueId: 'v1' })
  })
})
