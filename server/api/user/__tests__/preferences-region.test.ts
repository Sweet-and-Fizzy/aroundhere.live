import { describe, it, expect, vi, beforeEach } from 'vitest'

const userFindUnique = vi.fn()
const userUpdate = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ regionId: 'x' }))
const regionFindFirst = vi.fn()
const getUserSession = vi.fn()
const buildUserTasteProfile = vi.fn()

vi.mock('../../../utils/prisma', () => ({ default: { user: { findUnique: userFindUnique, update: userUpdate }, region: { findFirst: regionFindFirst } } }))
vi.mock('../../../services/artist-profile', () => ({ buildUserTasteProfile }))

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
    regionFindFirst.mockResolvedValue({ id: 'pv', isPublic: true })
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

  it('lets an admin choose a hidden region they are building, but nobody the holding region', async () => {
    getUserSession.mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } })
    body = { regionId: 'boston' }
    regionFindFirst.mockResolvedValue({ id: 'boston', isPublic: false })
    await save({})
    const where = regionFindFirst.mock.lastCall![0].where
    expect(where).not.toHaveProperty('isPublic')
    expect(where).toMatchObject({ id: 'boston', isActive: true, slug: { not: 'other' } })
  })

  it('saves only the area when that is all that was sent, leaving the weekly email as it was', async () => {
    body = { regionId: 'pv' }
    regionFindFirst.mockResolvedValue({ id: 'pv', isPublic: true })
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toEqual({ regionId: 'pv', areaPromptSentAt: null })
  })

  it('turns the weekly email off when the step sends it unticked with the area', async () => {
    body = { regionId: 'pv', enableRecommendations: false }
    regionFindFirst.mockResolvedValue({ id: 'pv', isPublic: true })
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toEqual({ regionId: 'pv', areaPromptSentAt: null, enableRecommendations: false })
  })

  it('leaves the weekly email on when the step sends it ticked with the area', async () => {
    body = { regionId: 'pv', enableRecommendations: true }
    regionFindFirst.mockResolvedValue({ id: 'pv', isPublic: true })
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toEqual({ regionId: 'pv', areaPromptSentAt: null, enableRecommendations: true })
  })

  it.each([
    ['a list', ['pv']],
    ['an object', { id: 'pv' }],
    ['a number', 7],
  ])('refuses an area sent as %s, before looking anything up', async (_label, regionId) => {
    body = { regionId }
    await expect(save({})).rejects.toMatchObject({ statusCode: 400 })
    expect(regionFindFirst).not.toHaveBeenCalled()
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('still saves other settings when the stored region has since been hidden', async () => {
    body = { regionId: 'old', emailNotifications: false }
    regionFindFirst.mockResolvedValue(null)
    await save({})
    expect(regionFindFirst).not.toHaveBeenCalled()
    expect(userUpdate).toHaveBeenCalled()
  })

  it('forgets that it asked for an area once the account has a usable one, so a later loss asks again', async () => {
    body = { regionId: 'pv' }
    regionFindFirst.mockResolvedValue({ id: 'pv', isPublic: true })
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toMatchObject({ areaPromptSentAt: null })
  })

  it('does not forget for a hidden region an admin moves to, which email still treats as no area', async () => {
    getUserSession.mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } })
    body = { regionId: 'boston' }
    regionFindFirst.mockResolvedValue({ id: 'boston', isPublic: false })
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toEqual({ regionId: 'boston' })
  })

  it.each([
    ['null', null],
    ['an empty value', ''],
  ])('refuses to clear the area of an account that has one (%s)', async (_label, regionId) => {
    body = { regionId, emailNotifications: false }
    await expect(save({})).rejects.toMatchObject({ statusCode: 400 })
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('accepts an empty area from an account that never had one, and changes nothing about it', async () => {
    userFindUnique.mockResolvedValue({ regionId: null })
    body = { regionId: null, emailNotifications: false }
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toEqual({ emailNotifications: false })
  })

  const usable = { id: 'old', slug: 'pioneer-valley', isActive: true, isPublic: true }

  it.each([
    ['another setting is saved', { emailNotifications: false }],
    ['the same area is saved again', { regionId: 'old' }],
  ])('forgets that it asked for an area when %s by an account whose area is usable', async (_label, sent) => {
    userFindUnique.mockResolvedValue({ regionId: 'old', region: usable })
    body = sent
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toMatchObject({ areaPromptSentAt: null })
  })

  it.each([
    ['hidden', { ...usable, isPublic: false }],
    ['retired', { ...usable, isActive: false }],
    ['the holding region', { ...usable, slug: 'other' }],
    ['missing', null],
  ])('does not forget when the area the account is left with is %s', async (_label, region) => {
    userFindUnique.mockResolvedValue({ regionId: region ? 'old' : null, region })
    body = { emailNotifications: false }
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toEqual({ emailNotifications: false })
  })
})

describe('what a person says they like', () => {
  it('recalculates picks when the words are cleared', async () => {
    body = { interestDescription: '' }
    await save({})
    expect(userUpdate.mock.lastCall![0].data).toMatchObject({ interestDescription: null })
    expect(buildUserTasteProfile).toHaveBeenCalledWith('u1')
  })

  it('does not recalculate when the words were not sent', async () => {
    body = { displayName: 'A' }
    await save({})
    expect(buildUserTasteProfile).not.toHaveBeenCalled()
  })
})
