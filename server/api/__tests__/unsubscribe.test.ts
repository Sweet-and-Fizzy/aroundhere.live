import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createUnsubscribeToken } from '../../utils/unsubscribe-token'

// An unsubscribe link turns off the kind of mail it came in, and nothing else.

const SECRET = 'a-test-only-value-that-is-long-enough'
const userUpdateMany = vi.fn(async (_args: { where: { id: string }; data: Record<string, unknown> }) => ({ count: 1 }))
let query: Record<string, unknown> = {}

vi.mock('../../utils/prisma', () => ({ prisma: { user: { updateMany: userUpdateMany } } }))
vi.stubEnv('NUXT_SESSION_PASSWORD', SECRET)
vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getQuery', () => query)
vi.stubGlobal('createError', (options: { statusCode: number; message: string }) => Object.assign(new Error(options.message), options))

const unsubscribe = (await import('../unsubscribe.post')).default as unknown as (event: unknown) => Promise<{ success: boolean; kind: string }>

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/unsubscribe', () => {
  it('turns off the weekly email, and only that, for a link from a weekly email', async () => {
    query = { token: createUnsubscribeToken('u1', SECRET) }
    await expect(unsubscribe({})).resolves.toEqual({ success: true, kind: 'weekly' })
    expect(userUpdateMany).toHaveBeenCalledOnce()
    expect(userUpdateMany.mock.lastCall![0]).toEqual({ where: { id: 'u1' }, data: { enableRecommendations: false } })
  })

  it('turns off artist alerts, and only those, for a link from an artist alert', async () => {
    query = { token: createUnsubscribeToken('u1', SECRET, 'artist-alerts') }
    await expect(unsubscribe({})).resolves.toEqual({ success: true, kind: 'artist-alerts' })
    expect(userUpdateMany).toHaveBeenCalledOnce()
    expect(userUpdateMany.mock.lastCall![0]).toEqual({ where: { id: 'u1' }, data: { notifyFavoriteArtists: false } })
  })

  it.each([
    ['no token', {}],
    ['a token that is not text', { token: ['a', 'b'] }],
    ['a token signed with something else', { token: createUnsubscribeToken('u1', 'another-secret', 'artist-alerts') }],
  ])('changes nothing for %s', async (_label, given) => {
    query = given
    await expect(unsubscribe({})).rejects.toMatchObject({ statusCode: 400 })
    expect(userUpdateMany).not.toHaveBeenCalled()
  })
})
