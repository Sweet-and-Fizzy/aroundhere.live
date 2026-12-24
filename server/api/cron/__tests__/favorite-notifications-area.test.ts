import { describe, it, expect, vi, beforeEach } from 'vitest'

// Favourite-artist alerts cover the account's area only: a touring artist's
// date in another city is not sent, and an account with no area gets no alert.

const userFindMany = vi.fn()
const userUpdate = vi.fn()
const eventFindMany = vi.fn()
const sendFavoriteNotificationEmail = vi.fn()

vi.mock('../../../utils/prisma', () => ({
  prisma: { user: { findMany: userFindMany, update: userUpdate }, event: { findMany: eventFindMany } },
}))
vi.mock('../../../utils/cron-auth', () => ({ verifyCronAuth: vi.fn() }))
vi.mock('../../../utils/email', () => ({ sendFavoriteNotificationEmail }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getQuery', () => ({}))

const run = (await import('../favorite-notifications.post')).default as unknown as (event: unknown) => Promise<{
  results: { emailsSent: number; usersSkipped: number }
}>

const pv = { id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', isActive: true, isPublic: true }
const account = {
  id: 'u1',
  email: 'someone@example.com',
  lastNotificationSent: null,
  favoriteArtists: [{ artistId: 'a1', artist: { name: 'Touring Band' } }],
}
const newShow = {
  id: 'e1',
  title: 'Touring Band',
  slug: 'touring-band',
  startsAt: new Date(Date.now() + 86_400_000),
  startTimeUnknown: false,
  imageUrl: null,
  locationName: null,
  locationCity: null,
  venue: { name: 'Iron Horse', city: 'Northampton' },
  eventArtists: [{ artistId: 'a1' }],
}

beforeEach(() => {
  vi.clearAllMocks()
  sendFavoriteNotificationEmail.mockResolvedValue({ success: true })
  eventFindMany.mockResolvedValue([newShow])
})

describe('favourite-artist alerts', () => {
  it("looks for new shows in the account's area only", async () => {
    userFindMany.mockResolvedValue([{ ...account, region: pv }])

    const result = await run({})

    expect(eventFindMany.mock.lastCall![0].where).toMatchObject({ regionId: 'pv', region: { isPublic: true } })
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledOnce()
    expect(result.results.emailsSent).toBe(1)
  })

  it.each([
    ['no region', null],
    ['a hidden region', { ...pv, id: 'boston', slug: 'boston', isPublic: false }],
    ['a retired region', { ...pv, isActive: false }],
    ['the holding region', { ...pv, id: 'other', slug: 'other' }],
  ])('sends nothing to an account with %s', async (_label, region) => {
    userFindMany.mockResolvedValue([{ ...account, region }])

    const result = await run({})

    expect(eventFindMany).not.toHaveBeenCalled()
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(userUpdate).not.toHaveBeenCalled()
    expect(result.results.usersSkipped).toBe(1)
  })
})

describe('how far back "new" reaches', () => {
  const DAY = 86_400_000
  const since = () => (eventFindMany.mock.lastCall![0].where.createdAt.gte as Date).getTime()

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z'), toFake: ['Date'] })
  })

  it('goes back to the last alert when that was within the week', async () => {
    const last = new Date('2026-12-20T12:00:00Z')
    userFindMany.mockResolvedValue([{ ...account, lastNotificationSent: last, region: pv }])
    await run({})
    expect(since()).toBe(last.getTime())
  })

  it('goes back no further than seven days after a long gap', async () => {
    userFindMany.mockResolvedValue([{ ...account, lastNotificationSent: new Date('2026-06-01T12:00:00Z'), region: pv }])
    await run({})
    expect(since()).toBe(Date.now() - 7 * DAY)
  })

  it('goes back a day for an account that has never had an alert', async () => {
    userFindMany.mockResolvedValue([{ ...account, lastNotificationSent: null, region: pv }])
    await run({})
    expect(since()).toBe(Date.now() - DAY)
  })
})

