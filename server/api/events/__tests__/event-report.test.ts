import { describe, it, expect, vi, beforeEach } from 'vitest'

const eventFindFirst = vi.fn()
const reportCreate = vi.fn()
const notifyEventReport = vi.fn()
const checkRateLimit = vi.fn()
let userId: string | undefined
let body: unknown

vi.mock('../../../utils/prisma', () => ({ prisma: { event: { findFirst: eventFindFirst }, eventReport: { create: reportCreate }, user: { findUnique: vi.fn() } } }))
vi.mock('../../../utils/rate-limit', () => ({ checkRateLimit }))
vi.mock('../../../services/notifications', () => ({ notifyEventReport }))
vi.mock('../../../utils/region-visibility', () => ({ regionAccess: async () => ({ event: { region: { isPublic: true } } }) }))
vi.mock('h3', () => ({ getRequestIP: () => '203.0.113.9' }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getRouterParam', () => 'e1')
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getUserSession', async () => ({ user: userId ? { id: userId } : undefined }))

const handler = (await import('../[id]/report.post')).default as unknown as (event: unknown) => Promise<unknown>

beforeEach(() => {
  vi.clearAllMocks()
  userId = undefined
  body = { reason: 'CANCELLED', message: ' Called off ' }
  eventFindFirst.mockResolvedValue({ id: 'e1', title: 'A show', slug: 'a-show' })
  reportCreate.mockResolvedValue({})
  notifyEventReport.mockResolvedValue(undefined)
  checkRateLimit.mockReturnValue(true)
})

describe('reporting a problem with an event', () => {
  it('stores the report with its details trimmed and tells staff', async () => {
    await expect(handler({})).resolves.toEqual({ success: true })
    expect(reportCreate).toHaveBeenCalledWith({ data: { eventId: 'e1', userId: null, reason: 'CANCELLED', message: 'Called off', ipAddress: '203.0.113.9' } })
    expect(notifyEventReport.mock.calls[0]![0]).toMatchObject({ eventSlug: 'a-show', reason: 'CANCELLED', message: 'Called off' })
  })

  it('refuses a venue reason, or no body', async () => {
    body = { reason: 'CLOSED' }
    await expect(handler({})).rejects.toMatchObject({ statusCode: 400 })
    body = null
    await expect(handler({})).rejects.toMatchObject({ statusCode: 400 })
    expect(reportCreate).not.toHaveBeenCalled()
  })

  it('shares the signed-out limit with venue reports', async () => {
    checkRateLimit.mockReturnValue(false)
    await expect(handler({})).rejects.toMatchObject({ statusCode: 429 })
    expect(checkRateLimit).toHaveBeenCalledWith('report:203.0.113.9', 5, 3600_000)
  })

  it('limits signed-in visitors by account', async () => {
    userId = 'u1'
    checkRateLimit.mockReturnValue(false)
    await expect(handler({})).rejects.toMatchObject({ statusCode: 429 })
    expect(checkRateLimit).toHaveBeenCalledWith('report:user:u1', 20, 3600_000)
  })

  it('refuses an event the visitor cannot see', async () => {
    eventFindFirst.mockResolvedValue(null)
    await expect(handler({})).rejects.toMatchObject({ statusCode: 404 })
    expect(reportCreate).not.toHaveBeenCalled()
  })
})
