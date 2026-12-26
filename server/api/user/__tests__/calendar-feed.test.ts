import { describe, it, expect, vi, beforeEach } from 'vitest'

const findUnique = vi.fn()
const updateMany = vi.fn()
const getUserSession = vi.fn()
const setHeader = vi.fn()

vi.mock('../../../utils/prisma', () => ({ default: { user: { findUnique, updateMany } } }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('setHeader', (_event: unknown, name: string, value: string) => setHeader(name, value))

type Handler = (event: unknown) => Promise<{ path: string }>
const read = (await import('../calendar-feed.get')).default as unknown as Handler
const replace = (await import('../calendar-feed.post')).default as unknown as Handler

const KEY = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345'

beforeEach(() => {
  vi.clearAllMocks()
  getUserSession.mockResolvedValue({ user: { id: 'u1' } })
})

describe('the address of an account\'s calendar', () => {
  it('needs a signed-in account', async () => {
    getUserSession.mockResolvedValue({})

    await expect(read({})).rejects.toMatchObject({ statusCode: 401 })
    await expect(replace({})).rejects.toMatchObject({ statusCode: 401 })
    expect(findUnique).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
  })

  it('gives the path holding the account\'s key and keeps the answer out of every store', async () => {
    findUnique.mockResolvedValue({ calendarFeedKey: KEY, isActive: true })

    expect(await read({})).toEqual({ path: `/feeds/${KEY}/calendar.ics` })
    expect(findUnique.mock.lastCall![0].where).toEqual({ id: 'u1' })
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store')
  })

  it('is not found for an account that is no longer active', async () => {
    findUnique.mockResolvedValue({ calendarFeedKey: KEY, isActive: false })

    await expect(read({})).rejects.toMatchObject({ statusCode: 404 })
  })

  it('replaces the key when a new address is asked for', async () => {
    updateMany.mockResolvedValue({ count: 1 })

    const { path } = await replace({})

    const stored = updateMany.mock.lastCall![0]
    expect(stored.where).toEqual({ id: 'u1', isActive: true })
    expect(path).toBe(`/feeds/${stored.data.calendarFeedKey}/calendar.ics`)
    expect(path).not.toContain(KEY)
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store')
  })
})
