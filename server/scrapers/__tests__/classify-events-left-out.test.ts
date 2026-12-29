import { expect, it, vi } from 'vitest'

const classifyWithFallback = vi.fn()
vi.mock('../../services/classifier', () => ({ classifier: { classifyWithFallback } }))
vi.mock('../../services/embeddings', () => ({
  generateEmbeddings: vi.fn(async () => []),
  buildEventEmbeddingText: vi.fn(() => ''),
}))
vi.mock('../../services/notifications', () => ({ sendSlackNotification: vi.fn(), deliverSlackNotification: vi.fn() }))

const { classifyPendingEvents } = await import('../classify-events')

it('gives up on an event the answer keeps leaving out, rather than asking for ever', async () => {
  const rows = ['answered', 'left-out'].map(id => ({
    id, title: id, description: null, genres: [], venue: null, isMusic: null as boolean | null, classificationAttempts: 0,
  }))
  type Where = { id?: { in: string[] }, submittedById?: unknown, classificationAttempts?: { lt?: number, gte?: number } }
  const prisma = {
    $queryRaw: async () => [],
    event: {
      findMany: async ({ where }: { where: Where }) => rows.filter(row =>
        row.isMusic === null
        && !where.submittedById
        && row.classificationAttempts < (where.classificationAttempts?.lt ?? Infinity)
        && row.classificationAttempts >= (where.classificationAttempts?.gte ?? 0)),
      update: async ({ where, data }: { where: { id: string }, data: object }) => Object.assign(rows.find(row => row.id === where.id)!, data),
      updateMany: async ({ where, data }: { where: Where, data: { classificationAttempts?: { increment: number }, isMusic?: boolean } }) => {
        for (const row of rows.filter(row => where.id!.in.includes(row.id))) {
          if (data.classificationAttempts) row.classificationAttempts += data.classificationAttempts.increment
          else Object.assign(row, data)
        }
      },
    },
  }
  classifyWithFallback.mockImplementation(async (inputs: { id: string }[]) => {
    if (classifyWithFallback.mock.calls.length > 10) throw new Error('asked more than ten times')
    return inputs.filter(input => input.id !== 'left-out').map(input => (
      { eventId: input.id, isMusic: false, eventType: 'OTHER', canonicalGenres: [], confidence: 1, artists: [] }
    ))
  })

  await classifyPendingEvents(prisma as never)

  expect(classifyWithFallback).toHaveBeenCalledTimes(3)
  // Kept for a person to look at, as when the answer fails outright
  expect(rows).toMatchObject([
    { id: 'answered', isMusic: false, classificationAttempts: 0 },
    { id: 'left-out', reviewStatus: 'FLAGGED', classificationAttempts: 3 },
  ])
})
