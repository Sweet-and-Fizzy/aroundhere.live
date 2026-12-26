import { describe, it, expect, vi, beforeEach } from 'vitest'

const eventFindMany = vi.fn()
const eventCount = vi.fn()
const eventUpdate = vi.fn()
const venueFindMany = vi.fn()
const venueCount = vi.fn()
const venueUpdate = vi.fn()
let role: string | undefined
let query: Record<string, string>
let body: Record<string, unknown>

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    eventReport: { findMany: eventFindMany, count: eventCount, updateMany: eventUpdate },
    venueReport: { findMany: venueFindMany, count: venueCount, updateMany: venueUpdate },
  },
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getRouterParam', () => 'rep1')
vi.stubGlobal('getUserSession', async () => ({ user: role ? { id: 'staff1', role } : undefined }))

const list = (await import('../reports/index.get')).default as unknown as (event: unknown) => Promise<{ items: unknown[] }>
const patch = (await import('../reports/[id].patch')).default as unknown as (event: unknown) => Promise<unknown>

beforeEach(() => {
  vi.clearAllMocks()
  role = 'MODERATOR'
  query = {}
  body = { status: 'RESOLVED' }
  for (const f of [eventFindMany, venueFindMany]) f.mockResolvedValue([])
  for (const f of [eventCount, venueCount]) f.mockResolvedValue(0)
  for (const f of [eventUpdate, venueUpdate]) f.mockResolvedValue({ count: 1 })
})

describe('the admin list of reports', () => {
  it('lists event reports unless asked for venues', async () => {
    await list({})
    expect(eventFindMany).toHaveBeenCalled()
    expect(venueFindMany).not.toHaveBeenCalled()
  })

  it('lists venue reports, with the venue, when asked', async () => {
    query = { kind: 'venue' }
    await list({})
    expect(eventFindMany).not.toHaveBeenCalled()
    expect(venueFindMany.mock.calls[0]![0].where).toEqual({ status: 'OPEN' })
    expect(venueFindMany.mock.calls[0]![0].include.venue).toEqual({ select: { id: true, name: true, slug: true } })
  })

  it("never sends reporters' addresses", async () => {
    await list({})
    query = { kind: 'venue' }
    await list({})
    expect(eventFindMany.mock.calls[0]![0].omit).toEqual({ ipAddress: true })
    expect(venueFindMany.mock.calls[0]![0].omit).toEqual({ ipAddress: true })
  })

  it('refuses a status it does not know', async () => {
    query = { status: 'NOPE' }
    await expect(list({})).rejects.toMatchObject({ statusCode: 400 })
  })

  it('is for staff only', async () => {
    role = 'USER'
    query = { kind: 'venue' }
    await expect(list({})).rejects.toMatchObject({ statusCode: 403 })
    expect(venueFindMany).not.toHaveBeenCalled()
  })
})

describe('resolving a report', () => {
  it('updates a venue report when told it is one', async () => {
    body = { status: 'DISMISSED', kind: 'venue' }
    await patch({})
    expect(venueUpdate.mock.calls[0]![0].where).toEqual({ id: 'rep1', status: 'OPEN' })
    expect(venueUpdate.mock.calls[0]![0].data).toMatchObject({ status: 'DISMISSED', resolvedBy: 'staff1' })
    expect(eventUpdate).not.toHaveBeenCalled()
  })

  it('updates an event report otherwise, as before', async () => {
    await patch({})
    expect(eventUpdate).toHaveBeenCalled()
    expect(venueUpdate).not.toHaveBeenCalled()
  })

  it('leaves a report already dealt with as it was', async () => {
    eventUpdate.mockResolvedValue({ count: 0 })
    await expect(patch({})).rejects.toMatchObject({ statusCode: 409 })
  })

  it('is for staff only', async () => {
    role = undefined
    body = { status: 'RESOLVED', kind: 'venue' }
    await expect(patch({})).rejects.toMatchObject({ statusCode: 403 })
    expect(venueUpdate).not.toHaveBeenCalled()
  })
})
