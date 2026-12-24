import { describe, it, expect, vi, beforeEach } from 'vitest'

// Asking to change the account's address sends mail to an address the person
// has not yet shown they own, so it is limited.

const userFindUnique = vi.fn()
const tokenCreate = vi.fn()
const getUserSession = vi.fn()
const emailsSend = vi.fn()
let ip = '203.0.113.5'
let body: Record<string, unknown> = {}

const prismaFake = { user: { findUnique: userFindUnique }, loginToken: { create: tokenCreate } }
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))
vi.mock('resend', () => ({ Resend: class { emails = { send: emailsSend } } }))
vi.mock('../../../services/alerting', () => ({ reportEmailFailure: vi.fn() }))
vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  getRequestIP: () => ip,
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://x.test' } }))
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const change = (await import('../change-email.post')).default as unknown as (event: unknown) => Promise<{ success: boolean }>

let n = 0
const attempt = () => change({}).then(() => 200, (e: { statusCode: number }) => e.statusCode)

beforeEach(() => {
  vi.clearAllMocks()
  n += 1
  ip = `192.0.2.${n}`
  body = { newEmail: 'new@example.com' }
  getUserSession.mockResolvedValue({ user: { id: `u${n}` } })
  userFindUnique.mockResolvedValue(null)
  emailsSend.mockResolvedValue({ data: { id: 'm1' }, error: null })
})

describe('asking to change the address', () => {
  it('sends a confirmation to the new address', async () => {
    expect(await attempt()).toBe(200)
    expect(emailsSend).toHaveBeenCalledOnce()
    expect(emailsSend.mock.lastCall![0].to).toBe('new@example.com')
    expect(tokenCreate.mock.lastCall![0].data.email).toBe('change:new@example.com')
  })

  it('stops after three an hour for one account, whatever addresses it names', async () => {
    const results = []
    for (let i = 0; i < 5; i++) {
      body = { newEmail: `new${i}@example.com` }
      ip = `192.0.2.${100 + i}`
      results.push(await attempt())
    }
    expect(results).toEqual([200, 200, 200, 429, 429])
    expect(emailsSend).toHaveBeenCalledTimes(3)
    expect(tokenCreate).toHaveBeenCalledTimes(3)
  })

  it('stops after ten an hour from one address on the network, whatever accounts ask', async () => {
    const results = []
    for (let i = 0; i < 12; i++) {
      getUserSession.mockResolvedValue({ user: { id: `shared-${n}-${i}` } })
      body = { newEmail: `shared-${n}-${i}@example.com` }
      results.push(await attempt())
    }
    expect(results.slice(0, 10)).toEqual(Array(10).fill(200))
    expect(results.slice(10)).toEqual([429, 429])
  })

  it('stops after three an hour to one address, whatever accounts and network addresses ask', async () => {
    const results = []
    for (let i = 0; i < 5; i++) {
      getUserSession.mockResolvedValue({ user: { id: `many-${n}-${i}` } })
      ip = `198.51.100.${i + 1}`
      body = { newEmail: i % 2 ? 'Target@Example.com' : 'target@example.com' }
      results.push(await attempt())
    }
    expect(results).toEqual([200, 200, 200, 429, 429])
    expect(emailsSend).toHaveBeenCalledTimes(3)
  })

  it('does not count a request it would have refused anyway', async () => {
    body = { newEmail: 'not an address' }
    for (let i = 0; i < 5; i++) expect(await attempt()).toBe(400)
    body = { newEmail: 'new@example.com' }
    expect(await attempt()).toBe(200)
  })
})
