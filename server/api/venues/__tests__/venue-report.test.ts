import { describe, it, expect, vi, beforeEach } from 'vitest'

const venueFindFirst = vi.fn()
const reportCreate = vi.fn()
const userFindUnique = vi.fn()
const notifyVenueReport = vi.fn()
const checkRateLimit = vi.fn()
let userId: string | undefined
let body: unknown
let venueWhere: Record<string, unknown>

vi.mock('../../../utils/prisma', () => ({ default: { venue: { findFirst: venueFindFirst }, venueReport: { create: reportCreate }, user: { findUnique: userFindUnique } } }))
vi.mock('../../../utils/rate-limit', () => ({ checkRateLimit }))
vi.mock('../../../services/notifications', () => ({ notifyVenueReport }))
vi.mock('../../../utils/region-visibility', () => ({ regionAccess: async () => ({ venue: venueWhere }) }))
vi.mock('h3', () => ({ getRequestIP: () => '203.0.113.9' }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getRouterParam', () => 'v1')
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getUserSession', async () => ({ user: userId ? { id: userId } : undefined }))

const handler = (await import('../[id]/report.post')).default as unknown as (event: unknown) => Promise<unknown>

beforeEach(() => {
  vi.clearAllMocks()
  userId = undefined
  body = { reason: 'CLOSED', message: 'Shut in May' }
  venueWhere = { region: { isPublic: true } }
  venueFindFirst.mockResolvedValue({ id: 'v1', name: 'The Iron Horse', slug: 'iron-horse' })
  reportCreate.mockResolvedValue({})
  notifyVenueReport.mockResolvedValue(undefined)
  checkRateLimit.mockReturnValue(true)
})

describe('reporting a problem with a venue', () => {
  it('stores the report and tells staff', async () => {
    await expect(handler({})).resolves.toEqual({ success: true })
    expect(reportCreate).toHaveBeenCalledWith({ data: { venueId: 'v1', userId: null, reason: 'CLOSED', message: 'Shut in May', ipAddress: '203.0.113.9' } })
    expect(notifyVenueReport).toHaveBeenCalledWith({ venueName: 'The Iron Horse', venueSlug: 'iron-horse', reason: 'CLOSED', message: 'Shut in May', reporterEmail: null })
  })

  it('looks the venue up only among those the visitor can see', async () => {
    await handler({})
    expect(venueFindFirst.mock.calls[0]![0].where).toEqual({ id: 'v1', region: { isPublic: true } })
  })

  it('refuses a venue the visitor cannot see, storing nothing', async () => {
    venueFindFirst.mockResolvedValue(null)
    await expect(handler({})).rejects.toMatchObject({ statusCode: 404 })
    expect(reportCreate).not.toHaveBeenCalled()
  })

  it('refuses a reason that is not one of the venue reasons', async () => {
    body = { reason: 'WRONG_DATE' }
    await expect(handler({})).rejects.toMatchObject({ statusCode: 400 })
    expect(reportCreate).not.toHaveBeenCalled()
  })

  it('limits signed-out visitors, sharing the limit with event reports', async () => {
    checkRateLimit.mockReturnValue(false)
    await expect(handler({})).rejects.toMatchObject({ statusCode: 429 })
    expect(checkRateLimit).toHaveBeenCalledWith('report:203.0.113.9', 5, 3600_000)
    expect(reportCreate).not.toHaveBeenCalled()
  })

  it('records who reported when signed in, and tells staff their email', async () => {
    userId = 'u1'
    userFindUnique.mockResolvedValue({ email: 'fan@example.test' })
    await handler({})
    expect(reportCreate.mock.calls[0]![0].data.userId).toBe('u1')
    expect(notifyVenueReport.mock.calls[0]![0].reporterEmail).toBe('fan@example.test')
  })

  it('limits signed-in visitors too, more loosely, by account', async () => {
    userId = 'u1'
    checkRateLimit.mockReturnValue(false)
    await expect(handler({})).rejects.toMatchObject({ statusCode: 429 })
    expect(checkRateLimit).toHaveBeenCalledWith('report:user:u1', 20, 3600_000)
    expect(reportCreate).not.toHaveBeenCalled()
  })

  it('still succeeds when the staff notice fails', async () => {
    notifyVenueReport.mockRejectedValue(new Error('slack down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(handler({})).resolves.toEqual({ success: true })
  })
})
