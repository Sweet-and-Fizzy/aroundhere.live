import { describe, it, expect, vi, beforeEach } from 'vitest'

const getUserSession = vi.fn()
const setHeader = vi.fn()
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('setHeader', setHeader)

const { accessFor, regionAccess, PUBLIC_ONLY } = await import('../region-visibility')

beforeEach(() => vi.clearAllMocks())

describe('what a visitor may see of hidden regions', () => {
  it.each([undefined, 'USER', 'user', ''])('limits role %s to public regions', (role) => {
    const access = accessFor(role)
    expect(access.seesHidden).toBe(false)
    expect(access.region).toEqual({ isPublic: true })
    expect(access.event).toEqual({ region: { isPublic: true } })
    expect(access.venue).toEqual({ region: { isPublic: true } })
  })

  it.each(['ADMIN', 'MODERATOR'])('lets %s see every region', (role) => {
    const access = accessFor(role)
    expect(access.seesHidden).toBe(true)
    expect(access.region).toEqual({})
    expect(access.event).toEqual({})
    expect(access.venue).toEqual({})
  })

  it('hides an artist whose only approved shows are in hidden regions, but not one with no shows', () => {
    expect(PUBLIC_ONLY.artist).toEqual({
      OR: [
        { eventArtists: { none: {} } },
        { eventArtists: { some: { event: { reviewStatus: 'APPROVED', region: { isPublic: true } } } } },
      ],
    })
    expect(accessFor('ADMIN').artist).toEqual({})
  })
})

describe('reading the visitor from a request', () => {
  it('treats a signed-out visitor as public and leaves caching alone', async () => {
    getUserSession.mockResolvedValue({})
    const access = await regionAccess({} as never)
    expect(access.seesHidden).toBe(false)
    expect(setHeader).not.toHaveBeenCalled()
  })

  it('never lets a response that may hold hidden regions be stored or shared', async () => {
    getUserSession.mockResolvedValue({ user: { id: 'a', role: 'ADMIN' } })
    const event = {} as never
    const access = await regionAccess(event)
    expect(access.seesHidden).toBe(true)
    expect(setHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, no-store')
  })

  it('falls back to public when the session cannot be read', async () => {
    getUserSession.mockRejectedValue(new Error('bad cookie'))
    const access = await regionAccess({} as never)
    expect(access.seesHidden).toBe(false)
  })
})
