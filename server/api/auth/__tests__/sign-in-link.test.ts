import { describe, it, expect, vi, beforeEach } from 'vitest'

// The emailed sign-in link: who can ask for one, what the link is, and which
// links the page that receives it will accept.

const userFindUnique = vi.fn()
const userCreate = vi.fn()
const userUpdate = vi.fn()
const regionFindFirst = vi.fn()
const tokenFindUnique = vi.fn()
const tokenCreate = vi.fn()
const tokenDelete = vi.fn()
const setUserSession = vi.fn()
const getUserSession = vi.fn()
const sendMagicLinkEmail = vi.fn()
const sendConfirmAddressEmail = vi.fn()
let ip = '203.0.113.5'
let body: Record<string, unknown> = {}
let query: Record<string, unknown> = {}

const prismaFake = {
  user: { findUnique: userFindUnique, create: userCreate, update: userUpdate },
  region: { findFirst: regionFindFirst },
  loginToken: { findUnique: tokenFindUnique, create: tokenCreate, delete: tokenDelete },
}
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../../utils/email', () => ({ sendMagicLinkEmail, sendConfirmAddressEmail }))
vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  getRequestIP: () => ip,
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('setUserSession', setUserSession)
vi.stubGlobal('useRuntimeConfig', () => ({ superAdminEmail: '', public: { siteUrl: 'https://x.test' } }))
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

vi.stubEnv('NUXT_SESSION_PASSWORD', 'a-secret')

type Handler<T> = (event: unknown) => Promise<T>
const sendLink = (await import('../send-magic-link.post')).default as unknown as Handler<{ success: boolean }>
const confirmLink = (await import('../../user/confirm-email-link.post')).default as unknown as Handler<{ sent: boolean }>
const verify = (await import('../verify.get')).default as unknown as Handler<{ success: boolean }>
const { sendSignInLink } = await import('../../../utils/sign-in-link')

const account = {
  id: 'u1',
  email: 'someone@example.com',
  role: 'USER',
  isActive: true,
  emailVerified: false,
  authMethods: ['password'],
  displayName: null,
  regionId: 'pv',
}
let n = 0

beforeEach(() => {
  vi.clearAllMocks()
  sendMagicLinkEmail.mockResolvedValue({ success: true })
  n += 1
  ip = `198.51.100.${n}`
  body = { email: `person${n}@example.com` }
  query = { token: 't1' }
  userFindUnique.mockResolvedValue({ ...account, email: `person${n}@example.com` })
  userUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...account, ...data }))
  regionFindFirst.mockResolvedValue({ id: 'pv' })
  getUserSession.mockResolvedValue({ user: { id: 'u1' } })
})

describe('sendSignInLink', () => {
  it('makes a link that lasts fifteen minutes', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z'), toFake: ['Date'] })
    await sendSignInLink({ id: 'u1', email: 'someone@example.com' })
    vi.useRealTimers()

    const token = tokenCreate.mock.lastCall![0].data
    expect(token).toMatchObject({ email: 'someone@example.com', userId: 'u1' })
    expect(token.expiresAt).toEqual(new Date('2026-12-23T12:15:00Z'))
    expect(token.token).toMatch(/^[0-9a-f]{64}$/)
    expect(sendMagicLinkEmail).toHaveBeenCalledWith('someone@example.com', `https://x.test/auth/verify?token=${token.token}`)
  })

  it('carries the destination in the link, encoded', async () => {
    await sendSignInLink({ id: 'u1', email: 'someone@example.com' }, '/events/x?tab=a&b=c')
    expect(sendMagicLinkEmail.mock.lastCall![1]).toMatch(/&redirect=%2Fevents%2Fx%3Ftab%3Da%26b%3Dc$/)
  })

  it('makes a different link each time', async () => {
    await sendSignInLink({ id: 'u1', email: 'someone@example.com' })
    await sendSignInLink({ id: 'u1', email: 'someone@example.com' })
    expect(tokenCreate.mock.calls[0]![0].data.token).not.toBe(tokenCreate.mock.calls[1]![0].data.token)
  })
})

describe('asking for a sign-in link', () => {
  it('says so when the email did not go out, so nobody waits for it', async () => {
    sendMagicLinkEmail.mockResolvedValue({ success: false, error: 'refused' })
    await expect(sendLink({})).rejects.toMatchObject({ statusCode: 500 })
  })

  it('sends one to the address given, carrying the destination', async () => {
    body = { ...body, redirect: '/my-events' }
    await sendLink({})
    expect(sendMagicLinkEmail).toHaveBeenCalledOnce()
    expect(sendMagicLinkEmail.mock.lastCall![0]).toBe(`person${n}@example.com`)
    expect(sendMagicLinkEmail.mock.lastCall![1]).toContain('&redirect=%2Fmy-events')
  })

  it('refuses something that is not one address', async () => {
    body = { email: 'x<victim@example.com>' }
    await expect(sendLink({})).rejects.toMatchObject({ statusCode: 400 })
    expect(sendMagicLinkEmail).not.toHaveBeenCalled()
  })

  it('stops after three an hour for one address', async () => {
    const results = []
    for (let i = 0; i < 5; i++) results.push(await sendLink({}).then(() => 200, (e: { statusCode: number }) => e.statusCode))
    expect(results).toEqual([200, 200, 200, 429, 429])
    expect(sendMagicLinkEmail).toHaveBeenCalledTimes(3)
  })
})

describe('the sign-in link and the confirmation link share one limit', () => {
  it('refuses the confirmation link once sign-in links have used the limit up', async () => {
    for (let i = 0; i < 3; i++) await sendLink({})
    await expect(confirmLink({})).rejects.toMatchObject({ statusCode: 429 })
    expect(sendMagicLinkEmail).toHaveBeenCalledTimes(3)
  })

  it('refuses a sign-in link once confirmation links have used the limit up', async () => {
    for (let i = 0; i < 3; i++) await confirmLink({})
    await expect(sendLink({})).rejects.toMatchObject({ statusCode: 429 })
    expect(sendConfirmAddressEmail).toHaveBeenCalledTimes(3)
    expect(sendMagicLinkEmail).not.toHaveBeenCalled()
  })
})

describe('opening a link', () => {
  const inAnHour = () => new Date(Date.now() + 3_600_000)
  const signInToken = { id: 'lt1', token: 't1', email: account.email, userId: 'u1', expiresAt: inAnHour(), user: account }

  it('signs in with a sign-in link and confirms the address', async () => {
    tokenFindUnique.mockResolvedValue(signInToken)
    expect((await verify({})).success).toBe(true)
    expect(userUpdate.mock.lastCall![0].data).toMatchObject({ emailVerified: true })
    expect(setUserSession).toHaveBeenCalledOnce()
    expect(tokenDelete).toHaveBeenCalledWith({ where: { id: 'lt1' } })
  })

  // The page calls this as it loads, and mail scanners load pages
  it('asks before dropping a password set before the address was confirmed, and leaves the link unused', async () => {
    tokenFindUnique.mockResolvedValue({ ...signInToken, user: { ...account, passwordHash: 'x' } })
    expect(await verify({})).toEqual({ removesPassword: true, needsArea: false })
    expect(userUpdate).not.toHaveBeenCalled()
    expect(setUserSession).not.toHaveBeenCalled()
    expect(tokenDelete).not.toHaveBeenCalled()
  })

  it('drops it once the person agrees', async () => {
    query = { token: 't1', removePassword: 'yes' }
    tokenFindUnique.mockResolvedValue({ ...signInToken, user: { ...account, passwordHash: 'x' } })
    expect(await verify({})).toMatchObject({ success: true, removesPassword: false })
    expect(userUpdate.mock.lastCall![0].data).toMatchObject({ emailVerified: true, passwordHash: null, authMethods: ['magic_link'] })
    // Only the password that was read: one reset at the same moment is kept
    expect(userUpdate.mock.lastCall![0].where).toEqual({ id: 'u1', passwordHash: 'x' })
  })

  it('keeps the password of an address already confirmed', async () => {
    tokenFindUnique.mockResolvedValue({ ...signInToken, user: { ...account, emailVerified: true, passwordHash: 'x' } })
    expect(await verify({})).toMatchObject({ success: true, removesPassword: false })
    expect(userUpdate.mock.lastCall![0].data).not.toHaveProperty('passwordHash')
  })

  it('accepts a sign-in link whatever the case of the stored address', async () => {
    tokenFindUnique.mockResolvedValue({ ...signInToken, email: 'Someone@Example.com' })
    expect((await verify({})).success).toBe(true)
  })

  it.each([
    ['a link made for another purpose', 'change:new@example.com'],
    ['a link made for another purpose, with the same address', `change:${account.email}`],
    ['a link for an address the account no longer has', 'old-address@example.com'],
  ])('refuses %s, signing nobody in and confirming nothing', async (_label, email) => {
    tokenFindUnique.mockResolvedValue({ ...signInToken, email })
    await expect(verify({})).rejects.toMatchObject({ statusCode: 401, message: 'Invalid or expired token' })
    expect(userUpdate).not.toHaveBeenCalled()
    expect(setUserSession).not.toHaveBeenCalled()
  })

  it('leaves a link made for another purpose unused, so it still works where it belongs', async () => {
    tokenFindUnique.mockResolvedValue({ ...signInToken, email: 'change:new@example.com' })
    await expect(verify({})).rejects.toMatchObject({ statusCode: 401 })
    expect(tokenDelete).not.toHaveBeenCalled()
  })
})
