import { describe, it, expect, vi, beforeEach } from 'vitest'
import { HOLDING_REGION_SLUG } from '../../../utils/geo'

// What "Choose your area" offers: public areas only, for everyone.

const regionFindMany = vi.fn()
const userFindUnique = vi.fn()
const getUserSession = vi.fn()
const suggestAreaFromRequest = vi.fn()
let ip = '203.0.113.5'

const prismaFake = { region: { findMany: regionFindMany }, user: { findUnique: userFindUnique } }
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../../utils/suggest-area', () => ({ suggestAreaFromRequest }))
vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  getRequestIP: () => ip,
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const choices = (await import('../area-choices.get')).default as unknown as (event: unknown) => Promise<{
  areas: Array<{ id: string }>
  currentId: string | null
  suggestedId: string | null
  weeklyEmail: boolean
  emailVerified: boolean
  confirmLinkSent: boolean
}>

const pv = { id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley' }
const ct = { id: 'ct', name: 'Hartford', slug: 'hartford' }
const flags = { timezone: 'America/New_York', isActive: true, isPublic: true }
let account = 0

beforeEach(() => {
  vi.clearAllMocks()
  // A fresh account and address each time, so the limit under test is the only one in play
  account += 1
  ip = `203.0.113.${account}`
  getUserSession.mockResolvedValue({ user: { id: `u${account}`, role: 'USER' } })
  regionFindMany.mockResolvedValue([ct, pv])
  userFindUnique.mockResolvedValue({ region: null, enableRecommendations: true })
  suggestAreaFromRequest.mockResolvedValue(null)
})

describe('the areas offered on "Choose your area"', () => {
  it('needs sign-in, and looks nothing up without it', async () => {
    getUserSession.mockResolvedValue({})
    await expect(choices({})).rejects.toMatchObject({ statusCode: 401 })
    expect(regionFindMany).not.toHaveBeenCalled()
    expect(suggestAreaFromRequest).not.toHaveBeenCalled()
  })

  it('lists active, public areas, without the holding region', async () => {
    const result = await choices({})
    expect(result.areas).toEqual([ct, pv])
    expect(regionFindMany.mock.lastCall![0].where).toEqual({ isActive: true, isPublic: true, slug: { not: HOLDING_REGION_SLUG } })
  })

  it('lists only public areas for an admin too', async () => {
    getUserSession.mockResolvedValue({ user: { id: `admin${account}`, role: 'ADMIN' } })
    await choices({})
    expect(regionFindMany.mock.lastCall![0].where).toMatchObject({ isPublic: true })
  })

  it("marks the account's own area", async () => {
    userFindUnique.mockResolvedValue({ region: { ...pv, ...flags }, enableRecommendations: true })
    expect((await choices({})).currentId).toBe('pv')
  })

  it('marks nothing as chosen for an account that points at a hidden region', async () => {
    getUserSession.mockResolvedValue({ user: { id: `admin${account}`, role: 'ADMIN' } })
    userFindUnique.mockResolvedValue({ region: { id: 'boston', name: 'Boston', slug: 'boston', ...flags, isPublic: false }, enableRecommendations: true })
    expect((await choices({})).currentId).toBeNull()
  })

  it('shows the weekly email as on for an account that has it on', async () => {
    expect((await choices({})).weeklyEmail).toBe(true)
  })

  it('shows the weekly email as off for an account that turned it off', async () => {
    userFindUnique.mockResolvedValue({ region: { ...pv, ...flags }, enableRecommendations: false })
    expect((await choices({})).weeklyEmail).toBe(false)
  })

  it('passes on the suggested area when it is one of those offered', async () => {
    suggestAreaFromRequest.mockResolvedValue(pv)
    expect((await choices({})).suggestedId).toBe('pv')
  })

  it('drops a suggestion that is not on the list', async () => {
    suggestAreaFromRequest.mockResolvedValue({ id: 'boston', name: 'Boston', slug: 'boston' })
    expect((await choices({})).suggestedId).toBeNull()
  })

  it('always lists the areas, however often it is asked', async () => {
    const results = []
    for (let i = 0; i < 80; i++) results.push((await choices({})).areas.length)
    expect(new Set(results)).toEqual(new Set([2]))
  })

  it('leaves the limit on location lookups to the lookup, telling it who is asking', async () => {
    await choices({})
    expect(suggestAreaFromRequest.mock.lastCall![2]).toEqual({ userId: `u${account}` })
  })

  it('says whether the address is confirmed, so the step can say when the email will start', async () => {
    userFindUnique.mockResolvedValue({ region: null, enableRecommendations: true, emailVerified: false })
    expect((await choices({})).emailVerified).toBe(false)
    userFindUnique.mockResolvedValue({ region: null, enableRecommendations: true, emailVerified: true })
    expect((await choices({})).emailVerified).toBe(true)
  })

  it('says a link was sent at sign-up only while that link can still work', async () => {
    const unconfirmed = { region: null, enableRecommendations: true, emailVerified: false, authMethods: ['password'] }
    const sentTo = async (account: object) => {
      userFindUnique.mockResolvedValue(account)
      return (await choices({})).confirmLinkSent
    }
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000)
    expect(await sentTo({ ...unconfirmed, createdAt: hoursAgo(1) })).toBe(true)
    expect(await sentTo({ ...unconfirmed, createdAt: hoursAgo(25) })).toBe(false)
    expect(await sentTo({ ...unconfirmed, createdAt: hoursAgo(1), authMethods: [] })).toBe(false)
  })
})
