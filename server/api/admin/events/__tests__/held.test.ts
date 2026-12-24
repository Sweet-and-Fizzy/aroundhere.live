import { describe, it, expect, vi, beforeEach } from 'vitest'

const findMany = vi.fn()
const count = vi.fn()
const getUserSession = vi.fn()

vi.mock('../../../../utils/prisma', () => ({ default: { event: { findMany, count } } }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('createError', (e: { statusCode: number; statusMessage: string }) => Object.assign(new Error(e.statusMessage), e))

const listHeld = (await import('../held.get')).default as unknown as (event: unknown) => Promise<{ events: { id: string; reason: string }[]; total: number; limit: number }>

const saved = (id: string, extra: object = {}) => ({
  id,
  title: 'CHRISTMAS HOURS',
  slug: `${id}-slug`,
  startsAt: new Date('2099-12-25T17:00:00Z'),
  classificationAttempts: 0,
  classificationConfidence: 0.9,
  venue: { name: 'The Drake', slug: 'the-drake' },
  ...extra,
})

beforeEach(() => {
  vi.clearAllMocks()
  getUserSession.mockResolvedValue({ user: { id: 'a', role: 'ADMIN' } })
  findMany.mockResolvedValue([])
  count.mockResolvedValue(0)
})

describe('the admin list of held listings', () => {
  it.each(['USER', undefined])('refuses role %s', async (role) => {
    getUserSession.mockResolvedValue(role ? { user: { id: 'u', role } } : {})
    await expect(listHeld({})).rejects.toMatchObject({ statusCode: 403 })
    expect(findMany).not.toHaveBeenCalled()
  })

  it('refuses someone who is not signed in', async () => {
    getUserSession.mockResolvedValue(null)
    await expect(listHeld({})).rejects.toMatchObject({ statusCode: 403 })
    expect(findMany).not.toHaveBeenCalled()
  })

  it.each(['ADMIN', 'MODERATOR'])('lists upcoming held listings nobody submitted for role %s', async (role) => {
    getUserSession.mockResolvedValue({ user: { id: 'a', role } })
    await listHeld({})

    const { where } = findMany.mock.calls[0]![0] as { where: Record<string, unknown> }
    expect(where).toEqual({ reviewStatus: 'FLAGGED', submittedById: null, isCancelled: false, startsAt: { gte: expect.any(Date) } })
  })

  it('returns a capped list and says how many there are in all', async () => {
    count.mockResolvedValue(350)
    const result = await listHeld({})

    const args = findMany.mock.calls[0]![0] as { take: number; where: unknown }
    expect(args.take).toBe(result.limit)
    expect(result.limit).toBeGreaterThan(0)
    expect(result.total).toBe(350)
    expect(count).toHaveBeenCalledWith({ where: args.where })
  })

  it('says why each listing is held, as far as the saved fields tell', async () => {
    findMany.mockResolvedValue([
      saved('notice'),
      saved('failed', { classificationAttempts: 3, classificationConfidence: 0.3 }),
      // A notice the summary backfill tried three times: attempts alone do not make it a failure
      saved('notice-retried', { classificationAttempts: 3, classificationConfidence: 0.9 }),
      saved('low-confidence', { classificationAttempts: 0, classificationConfidence: 0.3 }),
    ])

    const { events } = await listHeld({})

    expect(events.map(e => [e.id, e.reason])).toEqual([
      ['notice', 'notice'],
      ['failed', 'unclassified'],
      ['notice-retried', 'notice'],
      ['low-confidence', 'notice'],
    ])
  })
})
