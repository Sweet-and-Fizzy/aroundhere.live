import { describe, it, expect, vi, beforeEach } from 'vitest'

const findUnique = vi.fn()
const update = vi.fn()

vi.mock('../../../../utils/prisma', () => ({ prisma: { user: { findUnique, update } } }))

let body: { role?: string; isActive?: boolean }

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getUserSession', async () => ({ user: { id: 'admin1', role: 'ADMIN' } }))
vi.stubGlobal('getRouterParam', () => 'u1')
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('useRuntimeConfig', () => ({ superAdminEmail: 'boss@example.com' }))

const handler = (await import('../[id].put')).default as unknown as (event: unknown) => Promise<unknown>

beforeEach(() => {
  vi.clearAllMocks()
  findUnique.mockResolvedValue({ email: 'someone@example.com' })
  update.mockResolvedValue({ id: 'u1' })
})

describe('an admin updating an account', () => {
  it('clears the account\'s calendar address when it is deactivated', async () => {
    body = { isActive: false }

    await handler({})

    expect(update.mock.lastCall![0].data).toEqual({ isActive: false, calendarFeedKey: null })
  })

  it('leaves the calendar address alone otherwise', async () => {
    body = { isActive: true }
    await handler({})
    expect(update.mock.lastCall![0].data).toEqual({ isActive: true })

    body = { role: 'MODERATOR' }
    await handler({})
    expect(update.mock.lastCall![0].data).toEqual({ role: 'MODERATOR' })
  })

  it('does not hand the calendar address back', async () => {
    body = { isActive: false }

    await handler({})

    expect(update.mock.lastCall![0].select).not.toHaveProperty('calendarFeedKey')
  })
})
