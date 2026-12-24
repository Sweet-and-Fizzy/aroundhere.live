// Pins what the existing review endpoint does to a scraped listing, which the
// "Show this event" button relies on. The endpoint itself is unchanged.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const update = vi.fn()
const getUserSession = vi.fn()
const sendSubmissionStatusEmail = vi.fn(async () => {})
const classifySingleEvent = vi.fn(async () => {})

vi.mock('../../../../utils/prisma', () => ({ prisma: { event: { update } } }))
vi.mock('../../../../utils/email', () => ({ sendSubmissionStatusEmail }))
vi.mock('../../../../scrapers/classify-events', () => ({ classifySingleEvent }))

let body: unknown

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getRouterParam', () => 'e1')
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const review = (await import('../[id].patch')).default as unknown as (event: unknown) => Promise<{ reviewStatus: string }>

// A scraped listing that was held: already classified, nobody submitted it
const HELD = { id: 'e1', title: 'CHRISTMAS HOURS', slug: 'christmas-hours', isMusic: false, submittedBy: null }

beforeEach(() => {
  vi.clearAllMocks()
  body = { action: 'approve' }
  getUserSession.mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } })
  update.mockImplementation(async ({ data }) => ({ ...HELD, ...data }))
})

describe('showing a held scraped listing again', () => {
  it.each(['ADMIN', 'MODERATOR'])('lets role %s approve it and records who and when', async (role) => {
    getUserSession.mockResolvedValue({ user: { id: 'admin-1', role } })

    expect((await review({})).reviewStatus).toBe('APPROVED')

    expect(update).toHaveBeenCalledTimes(1)
    const args = update.mock.calls[0]![0] as { where: unknown; data: Record<string, unknown> }
    expect(args.where).toEqual({ id: 'e1' })
    expect(args.data).toEqual({ reviewStatus: 'APPROVED', reviewedBy: 'admin-1', reviewedAt: expect.any(Date) })
  })

  it('sends no email and does not classify the listing again', async () => {
    await review({})
    expect(sendSubmissionStatusEmail).not.toHaveBeenCalled()
    expect(classifySingleEvent).not.toHaveBeenCalled()
  })

  it.each(['USER', undefined])('refuses role %s', async (role) => {
    getUserSession.mockResolvedValue(role ? { user: { id: 'u', role } } : {})
    await expect(review({})).rejects.toMatchObject({ statusCode: 403 })
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses someone who is not signed in', async () => {
    getUserSession.mockResolvedValue(null)
    await expect(review({})).rejects.toMatchObject({ statusCode: 403 })
    expect(update).not.toHaveBeenCalled()
  })
})
