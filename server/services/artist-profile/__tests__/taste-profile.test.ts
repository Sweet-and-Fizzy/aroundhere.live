import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const findUnique = vi.fn()
const executeRaw = vi.fn(async (_sql: string, ..._values: unknown[]) => 1)
const queryRaw = vi.fn(async () => [] as Array<{ embedding: string }>)
const generateEmbedding = vi.fn(async (_text: string) => [1, 2])

vi.mock('../../../utils/prisma', () => {
  const prisma = { user: { findUnique }, $executeRawUnsafe: executeRaw, $queryRaw: queryRaw }
  return { default: prisma, prisma }
})
vi.mock('../../embeddings', () => ({ generateEmbedding }))

const { buildUserTasteProfile, buildUserTasteProfileImmediate } = await import('../index')

const likes = (over: { words?: string | null; genres?: string[]; artists?: string[] } = {}) => ({
  id: 'u1',
  interestDescription: over.words ?? null,
  favoriteArtists: (over.artists ?? []).map(artistId => ({ artistId })),
  favoriteGenres: (over.genres ?? []).map(genre => ({ genre })),
  favoriteEventTypes: [],
})

// The profile as the last write left it
const written = () => {
  const call = executeRaw.mock.lastCall
  return call ? { words: call[1], profile: call[2] } : null
}

beforeEach(() => {
  vi.resetAllMocks()
  executeRaw.mockResolvedValue(1)
  queryRaw.mockResolvedValue([])
  generateEmbedding.mockResolvedValue([1, 2])
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
})

describe('waiting for a recalculation', () => {
  it('gives everyone waiting the one result', async () => {
    findUnique.mockResolvedValue(likes({ genres: ['folk'] }))
    const answers: unknown[] = []
    void buildUserTasteProfile('u1').then(r => answers.push(r))
    await vi.advanceTimersByTimeAsync(1000)
    void buildUserTasteProfile('u1').then(r => answers.push(r))
    await vi.advanceTimersByTimeAsync(2500)
    expect(answers).toEqual([expect.objectContaining({ success: true }), expect.objectContaining({ success: true })])
    expect(findUnique).toHaveBeenCalledTimes(1)
  })

  it('keeps accounts apart', async () => {
    findUnique.mockResolvedValue(likes({ genres: ['folk'] }))
    void buildUserTasteProfile('u1')
    void buildUserTasteProfile('u2')
    await vi.advanceTimersByTimeAsync(2500)
    expect(findUnique.mock.calls.map(c => c[0].where.id).sort()).toEqual(['u1', 'u2'])
  })

  it('ends on the last change when it arrives during a slow recalculation', async () => {
    let finishFirst: (e: number[]) => void = () => {}
    findUnique.mockResolvedValueOnce(likes({ genres: ['folk'] })).mockResolvedValue(likes())
    generateEmbedding.mockImplementationOnce(() => new Promise((r) => { finishFirst = r }))
    void buildUserTasteProfile('u1')
    await vi.advanceTimersByTimeAsync(2000)
    void buildUserTasteProfile('u1')
    await vi.advanceTimersByTimeAsync(2500)
    finishFirst([1, 2])
    await vi.advanceTimersByTimeAsync(2500)
    expect(written()).toEqual({ words: null, profile: null })
  })
})

describe('a profile follows what is taken away', () => {
  it('is cleared when nothing is left to like', async () => {
    findUnique.mockResolvedValue(likes())
    expect(await buildUserTasteProfileImmediate('u1')).toMatchObject({ success: true })
    expect(written()).toEqual({ words: null, profile: null })
  })

  it('drops the words when only they were cleared', async () => {
    findUnique.mockResolvedValue(likes({ genres: ['folk'] }))
    await buildUserTasteProfileImmediate('u1')
    expect(written()).toEqual({ words: null, profile: '[1,2]' })
  })

  it('is cleared when nothing is known about the artists left', async () => {
    findUnique.mockResolvedValue(likes({ artists: ['a1'] }))
    await buildUserTasteProfileImmediate('u1')
    expect(written()).toEqual({ words: null, profile: null })
  })

  it('still holds the words when there are some', async () => {
    findUnique.mockResolvedValue(likes({ words: 'loud guitars' }))
    await buildUserTasteProfileImmediate('u1')
    expect(written()).toEqual({ words: '[1,2]', profile: '[1,2]' })
  })

  it('keeps the old profile when the recalculation fails', async () => {
    findUnique.mockResolvedValue(likes({ genres: ['folk'], words: 'loud guitars' }))
    generateEmbedding.mockResolvedValueOnce([1, 2]).mockRejectedValueOnce(new Error('no'))
    expect(await buildUserTasteProfileImmediate('u1')).toMatchObject({ success: false })
    // Only marked as due, so the nightly job tries again
    expect(executeRaw.mock.calls.map(c => String(c[0]))).toEqual([expect.stringContaining('"tasteProfileUpdatedAt" = NULL')])
    expect(String(executeRaw.mock.calls[0]![0])).not.toContain('Embedding')
  })
})

it('never runs two recalculations for one account at once, the nightly one included', async () => {
  let finishFirst: (e: number[]) => void = () => {}
  findUnique.mockResolvedValueOnce(likes({ genres: ['folk'] })).mockResolvedValue(likes())
  generateEmbedding.mockImplementationOnce(() => new Promise((r) => { finishFirst = r }))
  const nightly = buildUserTasteProfileImmediate('u1')
  await vi.advanceTimersByTimeAsync(0)
  const later = buildUserTasteProfileImmediate('u1')
  await vi.advanceTimersByTimeAsync(0)
  finishFirst([1, 2])
  await Promise.all([nightly, later])
  expect(written()).toEqual({ words: null, profile: null })
})
