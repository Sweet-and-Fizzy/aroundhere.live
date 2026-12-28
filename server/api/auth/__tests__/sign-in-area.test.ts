import { describe, it, expect, vi, beforeEach } from 'vitest'

// After signing in, an account with no area is sent to "Choose your area".
// Nothing is guessed or saved on the way.

const userFindUnique = vi.fn()
const userFindFirst = vi.fn()
const userUpdate = vi.fn()
const userCreate = vi.fn()
const regionFindFirst = vi.fn()
const tokenFindUnique = vi.fn()
const tokenDelete = vi.fn()
const resetFindUnique = vi.fn()
const setUserSession = vi.fn()
const setCookie = vi.fn()
const sendRedirect = vi.fn((_event: unknown, to: string) => to)
let cookies: Record<string, string> = {}

const prismaFake = {
  user: { findUnique: userFindUnique, findFirst: userFindFirst, update: userUpdate, create: userCreate },
  region: { findFirst: regionFindFirst },
  loginToken: { findUnique: tokenFindUnique, delete: tokenDelete },
  passwordResetToken: { findUnique: resetFindUnique, delete: vi.fn() },
}
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('bcrypt', () => ({ default: { compare: vi.fn(async () => true), hash: vi.fn(async () => 'hashed') } }))
vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  sendRedirect,
  getQuery: () => ({ code: 'from-google' }),
  getCookie: (_event: unknown, name: string) => cookies[name],
  setCookie,
  deleteCookie: vi.fn(),
}))

let body: Record<string, unknown> = {}
let query: Record<string, unknown> = {}
type GoogleOptions = { onSuccess: (event: unknown, result: { user: { email: string; sub: string; name?: string } }) => Promise<string> }
let google: GoogleOptions | undefined

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('defineOAuthGoogleEventHandler', (options: GoogleOptions) => {
  google = options
  return () => undefined
})
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('setUserSession', setUserSession)
vi.stubGlobal('useRuntimeConfig', () => ({ superAdminEmail: '' }))

type Handler = (event: unknown) => Promise<{ needsArea: boolean }>
const login = (await import('../login.post')).default as unknown as Handler
const verify = (await import('../verify.get')).default as unknown as Handler
const resetPassword = (await import('../reset-password.post')).default as unknown as Handler
await import('../../../routes/auth/google.get')

const account = {
  id: 'u1',
  email: 'someone@example.com',
  role: 'USER',
  isActive: true,
  passwordHash: 'x',
  emailVerified: true,
  authMethods: ['password', 'magic_link', 'google'],
  googleId: 'g1',
  displayName: 'Someone',
}

beforeEach(() => {
  vi.clearAllMocks()
  cookies = {}
  body = { email: 'someone@example.com', password: 'long-enough-password' }
  query = { token: 't1' }
  regionFindFirst.mockResolvedValue({ id: 'pv' })
})

describe('signing in with a password', () => {
  it('asks an account with no area to choose one, and saves nothing', async () => {
    userFindUnique.mockResolvedValue({ ...account, regionId: null })
    expect((await login({})).needsArea).toBe(true)
    expect(userUpdate).not.toHaveBeenCalled()
    expect(setUserSession).toHaveBeenCalledOnce()
  })

  it('does not ask an account that has an area', async () => {
    userFindUnique.mockResolvedValue({ ...account, regionId: 'pv' })
    expect((await login({})).needsArea).toBe(false)
  })

  it('asks an account whose region has been hidden or retired', async () => {
    userFindUnique.mockResolvedValue({ ...account, regionId: 'gone' })
    regionFindFirst.mockResolvedValue(null)
    expect((await login({})).needsArea).toBe(true)
    expect(userUpdate).not.toHaveBeenCalled()
  })
})

describe('signing in with the emailed link', () => {
  it('asks an account with no area to choose one, and saves nothing', async () => {
    tokenFindUnique.mockResolvedValue({ id: 'lt1', email: account.email, expiresAt: new Date(Date.now() + 60_000), user: { ...account, regionId: null } })
    expect((await verify({})).needsArea).toBe(true)
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('does not ask an account that has an area', async () => {
    tokenFindUnique.mockResolvedValue({ id: 'lt1', email: account.email, expiresAt: new Date(Date.now() + 60_000), user: { ...account, regionId: 'pv' } })
    expect((await verify({})).needsArea).toBe(false)
  })
})

describe('signing in by resetting a password', () => {
  beforeEach(() => {
    body = { token: 'r1', password: 'a-new-long-password' }
    resetFindUnique.mockResolvedValue({ id: 'rt1', userId: 'u1', email: account.email, expiresAt: new Date(Date.now() + 60_000), user: account })
  })

  it('asks an account with no area to choose one, and saves no area', async () => {
    userUpdate.mockResolvedValue({ ...account, regionId: null })
    expect((await resetPassword({})).needsArea).toBe(true)
    expect(userUpdate).toHaveBeenCalledOnce()
    expect(userUpdate.mock.lastCall![0].data).not.toHaveProperty('regionId')
  })

  it('does not ask an account that has an area', async () => {
    userUpdate.mockResolvedValue({ ...account, regionId: 'pv' })
    expect((await resetPassword({})).needsArea).toBe(false)
  })
})

describe('signing in with Google', () => {
  const googleUser = { user: { email: account.email, sub: 'g1', name: 'Someone' } }

  it('sends an account with no area to choose one, keeping the page it was heading to', async () => {
    cookies = { 'auth-redirect': '/events/some-show?tab=details' }
    userFindFirst.mockResolvedValue({ ...account, regionId: null })
    expect(await google!.onSuccess({}, googleUser)).toBe('/choose-area?redirect=%2Fevents%2Fsome-show%3Ftab%3Ddetails')
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('sends a brand new account to choose an area', async () => {
    userFindFirst.mockResolvedValue(null)
    userCreate.mockResolvedValue({ ...account, regionId: null })
    expect(await google!.onSuccess({}, googleUser)).toBe('/choose-area')
    expect(userCreate.mock.lastCall![0].data).not.toHaveProperty('regionId')
  })

  it('sends an account that has an area straight to the page it was heading to', async () => {
    cookies = { 'auth-redirect': '/my-events' }
    userFindFirst.mockResolvedValue({ ...account, regionId: 'pv' })
    expect(await google!.onSuccess({}, googleUser)).toBe('/my-events')
  })

  it('never carries a destination on another site through the step', async () => {
    cookies = { 'auth-redirect': '//evil.example/' }
    userFindFirst.mockResolvedValue({ ...account, regionId: null })
    expect(await google!.onSuccess({}, googleUser)).toBe('/choose-area')
  })

  it('keeps the inner destination when the session ran out on the step', async () => {
    cookies = { 'auth-redirect': '/choose-area?redirect=/events/x' }
    userFindFirst.mockResolvedValue({ ...account, regionId: null })
    expect(await google!.onSuccess({}, googleUser)).toBe('/choose-area?redirect=%2Fevents%2Fx')
  })

  it('sends an account that already has an area past the step', async () => {
    cookies = { 'auth-redirect': '/choose-area?redirect=/events/x' }
    userFindFirst.mockResolvedValue({ ...account, regionId: 'pv' })
    expect(await google!.onSuccess({}, googleUser)).toBe('/events/x')
  })
})

describe('an address its owner proves another way', () => {
  const unproven = { ...account, regionId: 'pv', emailVerified: false, authMethods: ['password'], googleId: null }

  it('loses the password set before, when the owner signs in with Google', async () => {
    userFindFirst.mockResolvedValue(unproven)
    userUpdate.mockResolvedValue({ ...unproven, emailVerified: true })
    await google!.onSuccess({}, { user: { email: account.email, sub: 'g1' } })
    expect(userUpdate.mock.lastCall![0].data).toMatchObject({ emailVerified: true, passwordHash: null, authMethods: ['google'] })
    expect(userUpdate.mock.lastCall![0].where).toEqual({ id: 'u1', passwordHash: 'x' })
    expect(setCookie.mock.lastCall!.slice(1, 3)).toEqual(['password-removed', '1'])
  })

  it('is not proven by a Google account with a different address', async () => {
    userFindFirst.mockResolvedValue({ ...unproven, googleId: 'g1', authMethods: ['password', 'google'] })
    await google!.onSuccess({}, { user: { email: 'other@example.com', sub: 'g1' } })
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('changes nothing on a deactivated account', async () => {
    userFindFirst.mockResolvedValue({ ...unproven, isActive: false })
    expect(await google!.onSuccess({}, { user: { email: account.email, sub: 'g1' } })).toBe('/login?error=account_disabled')
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('leaves the calendar key and waiting changes of a confirmed account alone when its password is reset', async () => {
    body = { token: 'r1', password: 'a-new-long-password' }
    resetFindUnique.mockResolvedValue({ id: 'rt1', userId: 'u1', email: account.email, expiresAt: new Date(Date.now() + 60_000), user: account })
    userUpdate.mockResolvedValue({ ...account, regionId: 'pv' })
    await resetPassword({})
    expect(userUpdate.mock.lastCall![0].data).not.toHaveProperty('calendarFeedKey')
    expect(userUpdate.mock.lastCall![0].data).not.toHaveProperty('loginTokens')
  })

  it('is confirmed by resetting the password from the emailed link', async () => {
    body = { token: 'r1', password: 'a-new-long-password' }
    resetFindUnique.mockResolvedValue({ id: 'rt1', userId: 'u1', email: account.email, expiresAt: new Date(Date.now() + 60_000), user: unproven })
    userUpdate.mockResolvedValue({ ...unproven, emailVerified: true })
    await resetPassword({})
    expect(userUpdate.mock.lastCall![0].data).toMatchObject({
      passwordHash: 'hashed', emailVerified: true, calendarFeedKey: null, loginTokens: { deleteMany: { email: { startsWith: 'change:' } } },
    })
  })
})
