import { describe, it, expect, vi, beforeEach } from 'vitest'

const userFindUnique = vi.fn()
const userUpdate = vi.fn(async () => ({ regionId: 'x' }))
const regionFindFirst = vi.fn()
const getUserSession = vi.fn()

vi.mock('../../../utils/prisma', () => ({ default: { user: { findUnique: userFindUnique, update: userUpdate }, region: { findFirst: regionFindFirst } } }))
vi.mock('../../../services/artist-profile', () => ({ buildUserTasteProfile: vi.fn() }))

let body: Record<string, unknown>

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('readBody', async () => body)
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('setHeader', vi.fn())
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))

const save = (await import('../preferences.put')).default as unknown as (event: unknown) => Promise<unknown>

beforeEach(() => {
  vi.clearAllMocks()
  getUserSession.mockResolvedValue({ user: { id: 'u1', role: 'USER' } })
  userFindUnique.mockResolvedValue({ regionId: 'old' })
})

describe('choosing a region in settings', () => {
  it('accepts a region the person can see', async () => {
    body = { regionId: 'pv' }
    regionFindFirst.mockResolvedValue({ id: 'pv' })
    await save({})
    expect(regionFindFirst.mock.lastCall![0].where).toMatchObject({ id: 'pv', isActive: true, isPublic: true })
    expect(userUpdate).toHaveBeenCalled()
  })

  it('refuses a hidden or unknown region', async () => {
    body = { regionId: 'hidden' }
    regionFindFirst.mockResolvedValue(null)
    await expect(save({})).rejects.toMatchObject({ statusCode: 400 })
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('still saves other settings when the stored region has since been hidden', async () => {
    body = { regionId: 'old', emailNotifications: false }
    regionFindFirst.mockResolvedValue(null)
    await save({})
    expect(regionFindFirst).not.toHaveBeenCalled()
    expect(userUpdate).toHaveBeenCalled()
  })
})
