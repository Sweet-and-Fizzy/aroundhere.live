import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createConfirmToken } from '../../../utils/confirm-address-token'

const findUnique = vi.fn()
const updateMany = vi.fn()
const setUserSession = vi.fn()
const getUserSession = vi.fn()
vi.mock('../../../utils/prisma', () => ({ prisma: { user: { findUnique, updateMany } } }))
let body: unknown
vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('setUserSession', setUserSession)
vi.stubGlobal('getUserSession', getUserSession)
vi.mock('bcrypt', () => ({ default: { compare: async (given: string, hash: string) => hash === `hash of ${given}` } }))
vi.stubEnv('NUXT_SESSION_PASSWORD', 'a-secret')

const confirm = (await import('../confirm-address.post')).default as unknown as (event: unknown) => Promise<unknown>
const user = { id: 'u1', email: 'someone@example.com', isActive: true, emailVerified: false, passwordHash: 'hash of right' }

beforeEach(() => {
  vi.clearAllMocks()
  findUnique.mockResolvedValue(user)
  updateMany.mockResolvedValue({ count: 1 })
  getUserSession.mockResolvedValue({ user: { id: 'u1' } })
  body = { token: createConfirmToken(user, 'a-secret') }
})

describe('pressing "Confirm this address"', () => {
  it('confirms that address and does nothing else: no sign-in, no password change', async () => {
    expect(await confirm({})).toEqual({ confirmed: true })
    expect(updateMany).toHaveBeenCalledWith({ where: { id: 'u1', email: 'someone@example.com' }, data: { emailVerified: true } })
    expect(setUserSession).not.toHaveBeenCalled()
  })

  // Whoever owns the address may not be who signed up with it. Letting them
  // confirm it would approve a password they never chose.
  it.each([[{}], [{ user: { id: 'someone-else' } }]])('asks for the password when the browser is not signed in to the account (%j)', async (session) => {
    getUserSession.mockResolvedValue(session)
    await expect(confirm({})).rejects.toMatchObject({ statusCode: 403 })
    body = { ...(body as object), password: 'wrong' }
    await expect(confirm({})).rejects.toMatchObject({ statusCode: 403 })
    expect(updateMany).not.toHaveBeenCalled()

    body = { ...(body as object), password: 'right' }
    expect(await confirm({})).toEqual({ confirmed: true })
    expect(setUserSession).not.toHaveBeenCalled()
  })

  it('asks for nothing when the address is already confirmed', async () => {
    getUserSession.mockResolvedValue({})
    findUnique.mockResolvedValue({ ...user, emailVerified: true, passwordHash: null })
    expect(await confirm({})).toEqual({ confirmed: true })
    expect(updateMany).not.toHaveBeenCalled()
  })

  it('takes no password for an account that has none', async () => {
    getUserSession.mockResolvedValue({})
    findUnique.mockResolvedValue({ ...user, passwordHash: null })
    body = { ...(body as object), password: 'right' }
    await expect(confirm({})).rejects.toMatchObject({ statusCode: 403 })
  })

  it('does not say it worked when the address changed meanwhile', async () => {
    updateMany.mockResolvedValue({ count: 0 })
    await expect(confirm({})).rejects.toMatchObject({ statusCode: 400 })
  })

  it('is harmless a second time', async () => {
    findUnique.mockResolvedValue({ ...user, emailVerified: true })
    expect(await confirm({})).toEqual({ confirmed: true })
  })

  it.each([
    ['the account has another address now', { ...user, email: 'new@example.com' }],
    ['the account is gone', null],
    ['the account is closed', { ...user, isActive: false }],
  ])('refuses when %s', async (_why, found) => {
    findUnique.mockResolvedValue(found)
    await expect(confirm({})).rejects.toMatchObject({ statusCode: 400 })
    expect(updateMany).not.toHaveBeenCalled()
  })

  it.each([[undefined], [{}], [{ token: 5 }], [{ token: 'x' }]])('refuses %j', async (sent) => {
    body = sent
    await expect(confirm({})).rejects.toMatchObject({ statusCode: 400 })
    expect(updateMany).not.toHaveBeenCalled()
  })
})
