import { describe, it, expect, vi, beforeEach } from 'vitest'

const findFirst = vi.fn()
const session = vi.fn()

vi.mock('../../../../utils/prisma', () => ({
  default: {
    event: { findFirst },
    userEventAttendance: { count: vi.fn(async () => 0), findUnique: vi.fn(async () => null) },
  },
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number }) => Object.assign(new Error('error'), e))
vi.stubGlobal('getRouterParam', () => 'the-band')
vi.stubGlobal('setHeader', vi.fn())
vi.stubGlobal('getUserSession', session)

type Page = { calendarFile: boolean, region: Record<string, unknown> }
const handler = (await import('../[slug].get')).default as unknown as (event: unknown) => Promise<Page>

function row(overrides: Record<string, unknown> = {}, isPublic = true) {
  return {
    id: 'evt1',
    slug: 'the-band',
    reviewStatus: 'APPROVED',
    eventType: 'MUSIC',
    submittedById: 'u1',
    venueId: null,
    eventArtists: [],
    region: { id: 'r1', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', isPublic },
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  session.mockResolvedValue({ user: { id: 'u1', role: 'USER' } })
})

describe('whether an event page offers a calendar file', () => {
  it('does for an approved, not private event in an area open to everyone', async () => {
    findFirst.mockResolvedValue(row())
    expect((await handler({})).calendarFile).toBe(true)
  })

  it('does not for an event still waiting for review', async () => {
    findFirst.mockResolvedValue(row({ reviewStatus: 'PENDING' }))
    expect((await handler({})).calendarFile).toBe(false)
  })

  it('does not for a private event', async () => {
    findFirst.mockResolvedValue(row({ eventType: 'PRIVATE' }))
    expect((await handler({})).calendarFile).toBe(false)
  })

  it('does not for an event in an area that is not open', async () => {
    findFirst.mockResolvedValue(row({}, false))
    expect((await handler({})).calendarFile).toBe(false)
  })

  it.each([true, false])('says nothing else about the area (open: %s)', async (isPublic) => {
    findFirst.mockResolvedValue(row({}, isPublic))
    expect((await handler({})).region).toEqual({ id: 'r1', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York' })
  })
})

describe('the text of an event page', () => {
  it('is cleaned again when shown, for one saved long ago', async () => {
    findFirst.mockResolvedValue(row({ descriptionHtml: '<p>Songs</p><img/onerror=alert(1) src=x>' }))
    expect((await handler({}) as Page & { descriptionHtml: string }).descriptionHtml).toBe('<p>Songs</p><img src="x" />')
  })
})
