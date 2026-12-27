import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isConfirmToken } from '../../../utils/confirm-address-token'

// "Send me the link" on "Choose your area": a link to the account's own
// address that confirms it and does nothing else.

const userFindUnique = vi.fn()
const sendConfirmAddressEmail = vi.fn()
const getUserSession = vi.fn()
let body: Record<string, unknown> = {}
let ip = '203.0.113.5'

const prismaFake = { user: { findUnique: userFindUnique } }
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('../../../utils/email', () => ({ sendConfirmAddressEmail }))
vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  getRequestIP: () => ip,
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://x.test' } }))
vi.stubGlobal('sendConfirmAddressEmail', sendConfirmAddressEmail)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

vi.stubEnv('NUXT_SESSION_PASSWORD', 'a-secret')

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
    expect(sendConfirmAddressEmail).not.toHaveBeenCalled()
  })

  it("sends a link that confirms the account's own address", async () => {
    expect(await send({})).toEqual({ sent: true })

    expect(userFindUnique.mock.lastCall![0].where).toEqual({ id: 'u1' })
    const [to, link] = sendConfirmAddressEmail.mock.lastCall!
    expect(to).toBe(email)
    expect(link).toMatch(/^https:\/\/x\.test\/auth\/confirm\?token=/)
    expect(isConfirmToken(new URL(link).searchParams.get('token')!, { id: 'u1', email }, 'a-secret')).toBe(true)
  })

  it('never takes an address, or anything else, from the request', async () => {
    body = { email: 'someone-else@example.com', redirect: 'https://evil.example/' }
    await send({})
    expect(sendConfirmAddressEmail.mock.lastCall![0]).toBe(email)
    expect(sendConfirmAddressEmail.mock.lastCall![1]).not.toContain('redirect')
  })

  it('sends nothing to an address that is already confirmed', async () => {
    userFindUnique.mockResolvedValue({ id: 'u1', email, emailVerified: true })
    expect(await send({})).toEqual({ sent: false })
    expect(sendConfirmAddressEmail).not.toHaveBeenCalled()
  })

  it('shares the sign-in link limit of three an hour for one address', async () => {
    const results = []
    for (let i = 0; i < 5; i++) results.push(await send({}).then(() => 200, (e: { statusCode: number }) => e.statusCode))
    expect(results).toEqual([200, 200, 200, 429, 429])
    expect(sendConfirmAddressEmail).toHaveBeenCalledTimes(3)
  })

  it('reports a failure to send', async () => {
    sendConfirmAddressEmail.mockRejectedValue(new Error('mail down'))
    await expect(send({})).rejects.toMatchObject({ statusCode: 500 })
  })
})
