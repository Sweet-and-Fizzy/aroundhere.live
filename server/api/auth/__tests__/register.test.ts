import { describe, it, expect, vi, beforeEach } from 'vitest'

const findUnique = vi.fn()
const update = vi.fn()
const create = vi.fn()
const setUserSession = vi.fn()
const sendConfirmAddressLink = vi.fn()

vi.mock('../../../utils/prisma', () => ({ prisma: { user: { findUnique, update, create } } }))
vi.mock('../../../utils/auth-rate-limit', () => ({ enforceAuthRateLimit: vi.fn() }))
vi.mock('../../../utils/confirm-address', () => ({ sendConfirmAddressLink }))
vi.mock('bcrypt', () => ({ default: { hash: vi.fn(async () => 'hashed') } }))

let body: { email: string; password: string }

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('setUserSession', setUserSession)

const register = (await import('../register.post')).default as unknown as (event: unknown) => Promise<{ success: boolean; needsArea: boolean }>

beforeEach(() => {
  vi.clearAllMocks()
  sendConfirmAddressLink.mockResolvedValue(undefined)
  body = { email: 'someone@example.com', password: 'long-enough-password' }
})

describe('registering with an email address', () => {
  it('creates an account and signs in when the address is new', async () => {
    findUnique.mockResolvedValue(null)
    create.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER' })

    const result = await register({})

    expect(result.success).toBe(true)
    expect(create).toHaveBeenCalledOnce()
    expect(setUserSession).toHaveBeenCalledOnce()
  })

  it('gives a new account no area, and says the area still has to be chosen', async () => {
    findUnique.mockResolvedValue(null)
    create.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER', regionId: null })

    const result = await register({})

    expect(result.needsArea).toBe(true)
    expect(create.mock.lastCall![0].data).not.toHaveProperty('regionId')
    expect(update).not.toHaveBeenCalled()
  })

  it('refuses an address that already has an account with a password', async () => {
    findUnique.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER', passwordHash: 'x' })

    await expect(register({})).rejects.toMatchObject({ statusCode: 400 })
    expect(update).not.toHaveBeenCalled()
    expect(setUserSession).not.toHaveBeenCalled()
  })

  it('never sets a password on, or signs in to, an existing account that has none', async () => {
    findUnique.mockResolvedValue({ id: 'm1', email: 'someone@example.com', role: 'MODERATOR', passwordHash: null })

    await expect(register({})).rejects.toMatchObject({ statusCode: 400 })
    expect(update).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(setUserSession).not.toHaveBeenCalled()
  })

  it('gives the same answer whether or not the existing account has a password', async () => {
    findUnique.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER', passwordHash: 'x' })
    const withPassword = await register({}).catch((e: Error) => e.message)
    findUnique.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER', passwordHash: null })
    const without = await register({}).catch((e: Error) => e.message)

    expect(without).toBe(withPassword)
  })

  it('sends a new account a link to confirm its address', async () => {
    findUnique.mockResolvedValue(null)
    create.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER' })
    await register({})
    expect(sendConfirmAddressLink).toHaveBeenCalledWith({ id: 'u1', email: 'someone@example.com' })
  })

  it('still creates the account when the link cannot be sent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    findUnique.mockResolvedValue(null)
    create.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER' })
    sendConfirmAddressLink.mockRejectedValue(new Error('mail down'))
    expect((await register({})).success).toBe(true)
  })

  it('sends nothing to an address that already has an account', async () => {
    findUnique.mockResolvedValue({ id: 'u1', email: 'someone@example.com', role: 'USER', passwordHash: 'x' })
    await expect(register({})).rejects.toMatchObject({ statusCode: 400 })
    expect(sendConfirmAddressLink).not.toHaveBeenCalled()
  })

  it.each(['x0 <victim@example.com>', 'x<victim@example.com>', 'a@b', 'a@b.c,d@e.f', 'plain'])('refuses %s, which is not one address', async (email) => {
    body = { email, password: 'long-enough-password' }
    await expect(register({})).rejects.toMatchObject({ statusCode: 400 })
    expect(create).not.toHaveBeenCalled()
    expect(sendConfirmAddressLink).not.toHaveBeenCalled()
  })
})
