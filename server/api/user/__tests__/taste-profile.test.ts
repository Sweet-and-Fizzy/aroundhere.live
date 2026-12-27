import { describe, expect, it, vi } from 'vitest'

const buildUserTasteProfile = vi.fn()
vi.mock('../../../services/artist-profile', () => ({ buildUserTasteProfile }))
vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('getUserSession', async () => ({ user: { id: 'u1' } }))
vi.stubGlobal('createError', (e: { message: string; statusCode: number }) => Object.assign(new Error(e.message), e))

const recalculate = (await import('../taste-profile.post')).default as unknown as (e: unknown) => Promise<unknown>

describe('asking for picks to be recalculated', () => {
  it('fails when the recalculation failed, so the page can offer another try', async () => {
    buildUserTasteProfile.mockResolvedValue({ success: false, error: 'no' })
    await expect(recalculate({})).rejects.toMatchObject({ statusCode: 502 })
  })

  it('answers when it worked', async () => {
    buildUserTasteProfile.mockResolvedValue({ success: true })
    expect(await recalculate({})).toMatchObject({ success: true })
  })
})
