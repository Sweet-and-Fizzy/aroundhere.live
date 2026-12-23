import { describe, it, expect, vi, beforeEach } from 'vitest'

const findUnique = vi.fn()
const update = vi.fn()
const getUserSession = vi.fn()

vi.mock('../../../../utils/prisma', () => ({ default: { region: { findUnique, update } } }))

let body: unknown

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getRouterParam', () => 'r1')
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const setVisibility = (await import('../[id].patch')).default as unknown as (event: unknown) => Promise<{ id: string; isPublic: boolean }>

beforeEach(() => {
  vi.clearAllMocks()
  body = { isPublic: true }
  getUserSession.mockResolvedValue({ user: { id: 'a', role: 'ADMIN' } })
  findUnique.mockResolvedValue({ id: 'r1', slug: 'boston' })
  update.mockImplementation(async ({ data }) => ({ id: 'r1', isPublic: data.isPublic }))
})

describe('making a region public or hidden', () => {
  it('lets an admin make a region public', async () => {
    expect(await setVisibility({})).toEqual({ id: 'r1', isPublic: true })
    expect(update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { isPublic: true }, select: { id: true, isPublic: true } })
  })

  it('lets an admin hide a region again', async () => {
    body = { isPublic: false }
    expect(await setVisibility({})).toEqual({ id: 'r1', isPublic: false })
  })

  it.each(['MODERATOR', 'USER', undefined])('refuses role %s', async (role) => {
    getUserSession.mockResolvedValue(role ? { user: { id: 'u', role } } : {})
    await expect(setVisibility({})).rejects.toMatchObject({ statusCode: 403 })
    expect(update).not.toHaveBeenCalled()
  })

  it.each([undefined, {}, { isPublic: 'true' }, { isPublic: 1 }])('refuses a body of %j', async (bad) => {
    body = bad
    await expect(setVisibility({})).rejects.toMatchObject({ statusCode: 400 })
    expect(update).not.toHaveBeenCalled()
  })

  it('never makes the holding region public', async () => {
    findUnique.mockResolvedValue({ id: 'r1', slug: 'other' })
    await expect(setVisibility({})).rejects.toMatchObject({ statusCode: 400 })
    expect(update).not.toHaveBeenCalled()
  })

  it('reports an unknown region', async () => {
    findUnique.mockResolvedValue(null)
    await expect(setVisibility({})).rejects.toMatchObject({ statusCode: 404 })
  })
})
