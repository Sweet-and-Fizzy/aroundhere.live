import { describe, it, expect, vi, beforeEach } from 'vitest'

// "Send me the link" on "Choose your area": a sign-in link to the account's
// own address, which confirms it when opened.

const userFindUnique = vi.fn()
const tokenCreate = vi.fn()
const sendMagicLinkEmail = vi.fn()
const getUserSession = vi.fn()
let body: Record<string, unknown> = {}
let ip = '203.0.113.5'

const prismaFake = { user: { findUnique: userFindUnique }, loginToken: { create: tokenCreate } }
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../../utils/email', () => ({ sendMagicLinkEmail }))
vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  getRequestIP: () => ip,
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://x.test' } }))
vi.stubGlobal('sendMagicLinkEmail', sendMagicLinkEmail)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const send = (await import('../confirm-email-link.post')).default as unknown as (event: unknown) => Promise<{ sent: boolean }>

let n = 0
let email = ''

beforeEach(() => {
  vi.clearAllMocks()
  sendMagicLinkEmail.mockResolvedValue({ success: true })
  n += 1
  ip = `203.0.113.${n}`
  email = `person${n}@example.com`
  body = {}
  getUserSession.mockResolvedValue({ user: { id: 'u1' } })
  userFindUnique.mockResolvedValue({ id: 'u1', email, emailVerified: false })
})

describe('sending the confirmation link from the step', () => {
  it('needs sign-in, and sends nothing without it', async () => {
    getUserSession.mockResolvedValue({})
    await expect(send({})).rejects.toMatchObject({ statusCode: 401 })
    expect(sendMagicLinkEmail).not.toHaveBeenCalled()
  })

  it("sends a sign-in link to the account's own address", async () => {
    expect(await send({})).toEqual({ sent: true })

    expect(userFindUnique.mock.lastCall![0].where).toEqual({ id: 'u1' })
    expect(tokenCreate).toHaveBeenCalledOnce()
    const token = tokenCreate.mock.lastCall![0].data
    expect(token).toMatchObject({ email, userId: 'u1' })
    expect(token.expiresAt.getTime()).toBeGreaterThan(Date.now())
    expect(sendMagicLinkEmail).toHaveBeenCalledWith(email, `https://x.test/auth/verify?token=${token.token}`)
  })

  it('never takes an address, or anything else, from the request', async () => {
    body = { email: 'someone-else@example.com', redirect: 'https://evil.example/' }
    await send({})
    expect(sendMagicLinkEmail.mock.lastCall![0]).toBe(email)
    expect(sendMagicLinkEmail.mock.lastCall![1]).not.toContain('redirect')
    expect(tokenCreate.mock.lastCall![0].data.email).toBe(email)
  })

  it('sends nothing to an address that is already confirmed', async () => {
    userFindUnique.mockResolvedValue({ id: 'u1', email, emailVerified: true })
    expect(await send({})).toEqual({ sent: false })
    expect(tokenCreate).not.toHaveBeenCalled()
    expect(sendMagicLinkEmail).not.toHaveBeenCalled()
  })

  it('shares the sign-in link limit of three an hour for one address', async () => {
    const results = []
    for (let i = 0; i < 5; i++) results.push(await send({}).then(() => 200, (e: { statusCode: number }) => e.statusCode))
    expect(results).toEqual([200, 200, 200, 429, 429])
    expect(sendMagicLinkEmail).toHaveBeenCalledTimes(3)
  })

  it('reports a failure to send', async () => {
    sendMagicLinkEmail.mockRejectedValue(new Error('mail down'))
    await expect(send({})).rejects.toMatchObject({ statusCode: 500 })
  })
})
