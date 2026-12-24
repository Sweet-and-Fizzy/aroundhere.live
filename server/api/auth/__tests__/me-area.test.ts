import { describe, it, expect, vi, beforeEach } from 'vitest'

const userFindUnique = vi.fn()
const regionFindFirst = vi.fn()
const getUserSession = vi.fn()

const prismaFake = { user: { findUnique: userFindUnique }, region: { findFirst: regionFindFirst } }
vi.mock('../../../utils/prisma', () => ({ prisma: prismaFake, default: prismaFake }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const me = (await import('../me.get')).default as unknown as (event: unknown) => Promise<{ user: { id: string }; needsArea: boolean }>

beforeEach(() => {
  vi.clearAllMocks()
  getUserSession.mockResolvedValue({ user: { id: 'u1', email: 'someone@example.com', role: 'USER' } })
})

describe('who am I', () => {
  it('refuses a visitor who is not signed in', async () => {
    getUserSession.mockResolvedValue({})
    await expect(me({})).rejects.toMatchObject({ statusCode: 401 })
  })

  it('says an account with no area still has to choose one', async () => {
    userFindUnique.mockResolvedValue({ regionId: null })
    expect(await me({})).toMatchObject({ user: { id: 'u1' }, needsArea: true })
  })

  it('says nothing is needed for an account with an area', async () => {
    userFindUnique.mockResolvedValue({ regionId: 'pv' })
    regionFindFirst.mockResolvedValue({ id: 'pv' })
    expect((await me({})).needsArea).toBe(false)
  })

  it('asks again when the account points at a region that is now hidden', async () => {
    userFindUnique.mockResolvedValue({ regionId: 'hidden' })
    regionFindFirst.mockResolvedValue(null)
    expect((await me({})).needsArea).toBe(true)
    expect(regionFindFirst.mock.lastCall![0].where).toMatchObject({ id: 'hidden', isPublic: true, isActive: true })
  })
})
