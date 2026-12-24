import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const classifyWithFallback = vi.fn()
const confirmVenueNotice = vi.fn()
const sendSlackNotification = vi.fn()
// The notice notes go through the sender that reports whether Slack took them
const deliverSlackNotification = vi.fn()
vi.mock('../../services/classifier', () => ({ classifier: { classifyWithFallback, confirmVenueNotice } }))
vi.mock('../../services/embeddings', () => ({
  generateEmbeddings: vi.fn(async () => []),
  buildEventEmbeddingText: vi.fn(() => ''),
}))
vi.mock('../../services/notifications', () => ({ sendSlackNotification, deliverSlackNotification }))

const {
  classifyPendingEvents,
  classifySingleEvent,
  backfillMissingSummaries,
  NOTICE_HOLD_CONFIDENCE,
  MAX_NOTICE_HOLDS_PER_RUN,
  MAX_NOTICE_NOMINATIONS_PER_RUN,
} = await import('../classify-events')

type Row = {
  id: string
  title: string
  slug: string
  description: string | null
  genres: string[]
  startsAt: Date
  venue: { name: string }
  venueId: string
  isMusic: boolean | null
  reviewStatus: string
  reviewedAt: Date | null
  submittedById: string | null
}

const row = (id: string, title: string, extra: Partial<Row> = {}): Row => ({
  id,
  title,
  slug: `${id}-slug`,
  description: null,
  genres: [],
  startsAt: new Date('2099-12-25T17:00:00Z'),
  venue: { name: 'The Drake' },
  isMusic: null,
  reviewStatus: 'APPROVED',
  reviewedAt: null,
  submittedById: null,
  ...extra,
  venueId: extra.venueId ?? `venue-${(extra.venue ?? { name: 'The Drake' }).name}`,
})

type Where = {
  id?: string | { in: string[] }
  isMusic?: null
  reviewStatus?: string
  reviewedAt?: null
  submittedById?: null | { not: null }
  classificationAttempts?: { lt?: number; gte?: number }
}

/** An events table that honours the filters classification and the hold rely on. */
function createDb(rows: Row[]) {
  const matches = (r: Row, where: Where) => {
    const ids = typeof where.id === 'string' ? [where.id] : where.id?.in
    if (ids && !ids.includes(r.id)) return false
    if (where.isMusic === null && r.isMusic !== null) return false
    if (where.reviewStatus !== undefined && r.reviewStatus !== where.reviewStatus) return false
    if (where.reviewedAt === null && r.reviewedAt !== null) return false
    if (where.submittedById === null && r.submittedById !== null) return false
    if (where.submittedById && r.submittedById === null) return false
    return true
  }
  const prisma = {
    $queryRaw: vi.fn(async () => [] as { id: string }[]),
    $executeRawUnsafe: vi.fn(),
    event: {
      findUnique: async ({ where }: { where: { id: string } }) => rows.find(r => r.id === where.id) ?? null,
      findMany: vi.fn(async ({ where, take }: { where: Where; take?: number }) => {
        // The stuck-events query asks for rows at the attempt limit; none here
        if (where.classificationAttempts?.gte) return []
        return rows.filter(r => matches(r, where)).slice(0, take)
      }),
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        Object.assign(rows.find(r => r.id === where.id)!, data)
        return {}
      },
      updateMany: vi.fn(async ({ where, data }: { where: Where; data: Partial<Row> }) => {
        const hit = rows.filter(r => matches(r, where))
        hit.forEach(r => Object.assign(r, data))
        return { count: hit.length }
      }),
    },
    artist: { findMany: async () => [], create: async () => ({}) },
    eventArtist: { count: async () => 0, create: async () => ({}) },
  }
  return prisma
}

const judged = (eventId: string, noticeConfidence: number) => ({
  eventId,
  isMusic: false,
  eventType: 'OTHER',
  canonicalGenres: [],
  artists: [],
  confidence: 0.9,
  noticeConfidence,
})

/** The batch answer: each listing's notice confidence by id, 0 when not named. */
const batchSays = (byId: Record<string, number>) =>
  classifyWithFallback.mockImplementation(async (inputs: { id: string }[]) => inputs.map(i => judged(i.id, byId[i.id] ?? 0)))

const slackText = () => deliverSlackNotification.mock.calls.map(c => JSON.stringify(c)).join('\n')
const statuses = (rows: Row[]) => rows.map(r => r.reviewStatus)

let log: ReturnType<typeof vi.spyOn>
let errorLog: ReturnType<typeof vi.spyOn>
const logged = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls.map(c => c.join(' '))

beforeEach(() => {
  vi.clearAllMocks()
  deliverSlackNotification.mockResolvedValue(true)
  confirmVenueNotice.mockResolvedValue(0.95)
  log = vi.spyOn(console, 'log').mockImplementation(() => {})
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe('holding venue notices when events are classified', () => {
  it('holds a listing judged a notice in the batch and again on its own', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    batchSays({ n1: 0.98 })

    await classifyPendingEvents(createDb(rows) as never)

    expect(rows[0]!.reviewStatus).toBe('FLAGGED')
    expect(confirmVenueNotice).toHaveBeenCalledTimes(1)
    expect(confirmVenueNotice).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', title: 'CHRISTMAS HOURS' }))
  })

  it('does not hold when the listing judged on its own is not a notice', async () => {
    const rows = [row('e1', 'NRBQ'), row('e2', 'Dinosaur Jr.')]
    batchSays({ e1: 0.97, e2: 0.97 })
    confirmVenueNotice.mockResolvedValue(0)

    await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows)).toEqual(['APPROVED', 'APPROVED'])
    expect(deliverSlackNotification).not.toHaveBeenCalled()
  })

  it('does not hold when the second check is only fairly sure', async () => {
    const rows = [row('e1', 'Gallery Open Hours')]
    batchSays({ e1: 0.97 })
    confirmVenueNotice.mockResolvedValue(NOTICE_HOLD_CONFIDENCE - 0.01)

    await classifyPendingEvents(createDb(rows) as never)

    expect(rows[0]!.reviewStatus).toBe('APPROVED')
  })

  it('does not hold when the second check fails, and carries on with the run', async () => {
    const rows = [row('e1', 'NRBQ'), row('n1', 'CHRISTMAS HOURS')]
    batchSays({ e1: 0.97, n1: 0.97 })
    confirmVenueNotice.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(0.95)

    const result = await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows)).toEqual(['APPROVED', 'FLAGGED'])
    expect(result.failed).toBe(0)
  })

  it('does not ask a second time about a listing the batch did not nominate', async () => {
    const rows = [row('at', 'Closing at'), row('below', 'Closing Time')]
    batchSays({ at: NOTICE_HOLD_CONFIDENCE, below: NOTICE_HOLD_CONFIDENCE - 0.01 })

    await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows)).toEqual(['FLAGGED', 'APPROVED'])
    expect(confirmVenueNotice).toHaveBeenCalledTimes(1)
  })

  it('leaves a listing alone when the result carries no judgement', async () => {
    const rows = [row('e1', 'Show')]
    const withoutJudgement: Partial<ReturnType<typeof judged>> = judged('e1', 1)
    delete withoutJudgement.noticeConfidence
    classifyWithFallback.mockResolvedValue([withoutJudgement])

    await classifyPendingEvents(createDb(rows) as never)

    expect(rows[0]!.reviewStatus).toBe('APPROVED')
    expect(confirmVenueNotice).not.toHaveBeenCalled()
    expect(deliverSlackNotification).not.toHaveBeenCalled()
  })

  it('does not check or hold a public listing that someone submitted', async () => {
    const rows = [row('sub', 'CLOSED', { submittedById: 'u1' })]
    batchSays({ sub: 0.99 })

    await classifyPendingEvents(createDb(rows) as never)

    expect(confirmVenueNotice).not.toHaveBeenCalled()
    expect(rows[0]!.reviewStatus).toBe('APPROVED')
  })

  it('does not hold or check a listing a person has reviewed, one already held, or a submission', async () => {
    const rows = [
      row('reviewed', 'CHRISTMAS HOURS', { reviewedAt: new Date('2099-01-01') }),
      row('held', 'CLOSED', { reviewStatus: 'FLAGGED' }),
      row('pending', 'CLOSED', { reviewStatus: 'PENDING', submittedById: 'u1' }),
    ]
    batchSays({ reviewed: 0.99, held: 0.99, pending: 0.99 })

    await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows)).toEqual(['APPROVED', 'FLAGGED', 'PENDING'])
    expect(confirmVenueNotice).not.toHaveBeenCalled()
    expect(deliverSlackNotification).not.toHaveBeenCalled()
  })

  it('classifies submitted listings in requests of their own, apart from scraped ones', async () => {
    const rows = [
      row('s1', 'NRBQ'),
      row('u1', 'Winter Showcase', { reviewStatus: 'PENDING', submittedById: 'user-1' }),
      row('s2', 'Open Mic'),
    ]
    batchSays({})

    await classifyPendingEvents(createDb(rows) as never)

    const batches = classifyWithFallback.mock.calls.map(c => (c[0] as { id: string }[]).map(i => i.id))
    expect(batches).toEqual([['s1', 's2'], ['u1']])
    expect(rows.every(r => r.isMusic !== null)).toBe(true)
  })

  it('does not hold on re-classification, so an approved listing stays approved', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS', { isMusic: false })]
    const prisma = createDb(rows)
    prisma.$queryRaw.mockResolvedValue([{ id: 'n1' }])
    batchSays({ n1: 0.99 })

    await backfillMissingSummaries(prisma as never)

    expect(classifyWithFallback).toHaveBeenCalledTimes(1)
    expect(rows[0]!.reviewStatus).toBe('APPROVED')
    expect(confirmVenueNotice).not.toHaveBeenCalled()
  })

  it('does not hold a submission an admin has just approved', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    batchSays({ n1: 0.99 })

    await classifySingleEvent(createDb(rows) as never, 'n1')

    expect(rows[0]!.reviewStatus).toBe('APPROVED')
    expect(confirmVenueNotice).not.toHaveBeenCalled()
  })
})

describe('the limit on holds in one run', () => {
  const notices = (n: number) => Array.from({ length: n }, (_, i) => row(`n${i}`, `Closed ${i}`))
  const all = (rows: Row[], value: number) => Object.fromEntries(rows.map(r => [r.id, value]))

  it('holds as many as the limit allows', async () => {
    const rows = notices(MAX_NOTICE_HOLDS_PER_RUN)
    batchSays(all(rows, 0.97))

    await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows).every(s => s === 'FLAGGED')).toBe(true)
  })

  it('holds none when more than the limit were confirmed, and says so with the list', async () => {
    const rows = [...notices(MAX_NOTICE_HOLDS_PER_RUN + 1), row('e1', 'Moon Hollow')]
    batchSays(all(rows.slice(0, -1), 0.97))

    await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows).every(s => s === 'APPROVED')).toBe(true)
    expect(deliverSlackNotification).toHaveBeenCalledTimes(1)
    const text = slackText()
    expect(text).toContain('Nothing was hidden')
    expect(text).toContain('Closed 0')
    expect(text).toContain(`Closed ${MAX_NOTICE_HOLDS_PER_RUN}`)
    expect(text).not.toContain('Moon Hollow')
    expect(logged(log).filter(l => l.includes('Not held')).length).toBe(MAX_NOTICE_HOLDS_PER_RUN + 1)
  })

  it('counts a listing once when the batch answer names it twice', async () => {
    const rows = notices(6)
    classifyWithFallback.mockImplementation(async (inputs: { id: string }[]) =>
      inputs.flatMap(i => [judged(i.id, 0.97), judged(i.id, 0.97)]))

    await classifyPendingEvents(createDb(rows) as never)

    expect(confirmVenueNotice).toHaveBeenCalledTimes(6)
    expect(statuses(rows).every(s => s === 'FLAGGED')).toBe(true)
    expect(slackText()).toContain('Held 6')
  })
})

describe('the bound on second checks in one run', () => {
  const OVER = MAX_NOTICE_NOMINATIONS_PER_RUN + 5
  const flood = (n: number) => Array.from({ length: n }, (_, i) => row(`f${i}`, `Flood ${i}`, { venue: { name: `Venue ${i}` } }))

  it('checks no more than the bound, and still holds the ones it confirmed', async () => {
    const rows = flood(OVER)
    batchSays(Object.fromEntries(rows.map(r => [r.id, 0.97])))
    const real = new Set(['f0', 'f1', 'f2', 'f3', 'f4'])
    confirmVenueNotice.mockImplementation(async (e: { id: string }) => (real.has(e.id) ? 0.95 : 0))

    await classifyPendingEvents(createDb(rows) as never)

    expect(confirmVenueNotice).toHaveBeenCalledTimes(MAX_NOTICE_NOMINATIONS_PER_RUN)
    expect(rows.filter(r => r.reviewStatus === 'FLAGGED').map(r => r.id).sort()).toEqual([...real].sort())
    expect(deliverSlackNotification).toHaveBeenCalledTimes(1)
    const text = slackText()
    expect(text).toContain('Held 5')
    expect(text).toContain(`${OVER} were nominated`)
    expect(text).toContain(`${MAX_NOTICE_NOMINATIONS_PER_RUN} were checked`)
    expect(text).toContain('5 were not checked')
  })

  it('says truthfully that the rest were not checked when none was confirmed', async () => {
    const rows = flood(OVER)
    batchSays(Object.fromEntries(rows.map(r => [r.id, 0.97])))
    confirmVenueNotice.mockResolvedValue(0)

    await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows).every(s => s === 'APPROVED')).toBe(true)
    expect(deliverSlackNotification).toHaveBeenCalledTimes(1)
    const text = slackText()
    expect(text).toContain('Nothing was hidden')
    expect(text).toContain(`${OVER} were nominated`)
    expect(text).toContain(`${MAX_NOTICE_NOMINATIONS_PER_RUN} were checked`)
    expect(text).toContain('5 were not checked')
    expect(text).not.toContain('None looked like a notice when checked a second time.')
    expect(logged(log).filter(l => l.includes('not checked')).length).toBe(5)
  })

  it('still checks one venue\'s notice when another venue floods the run', async () => {
    const rows = [
      ...Array.from({ length: 60 }, (_, i) => row(`f${i}`, `Flood ${i}`, { venue: { name: 'Flood Hall' } })),
      row('real', 'CHRISTMAS HOURS', { venue: { name: 'Hilltop Tavern' }, startsAt: new Date('2099-12-31T17:00:00Z') }),
    ]
    batchSays(Object.fromEntries(rows.map(r => [r.id, 0.97])))
    confirmVenueNotice.mockImplementation(async (e: { id: string }) => (e.id === 'real' ? 0.95 : 0))

    await classifyPendingEvents(createDb(rows) as never)

    expect(confirmVenueNotice).toHaveBeenCalledTimes(MAX_NOTICE_NOMINATIONS_PER_RUN)
    expect(rows.find(r => r.id === 'real')!.reviewStatus).toBe('FLAGGED')
  })

  it('runs second checks a few at a time, not all at once and not one by one', async () => {
    const rows = flood(12)
    batchSays(Object.fromEntries(rows.map(r => [r.id, 0.97])))
    let running = 0
    let most = 0
    confirmVenueNotice.mockImplementation(async () => {
      most = Math.max(most, ++running)
      await new Promise(resolve => setTimeout(resolve, 5))
      running--
      return 0
    })

    await classifyPendingEvents(createDb(rows) as never)

    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThanOrEqual(5)
  })
})

describe('a person or another run acting between the second check and the write', () => {
  it('does not hold or report a listing someone approved meanwhile', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    batchSays({ n1: 0.98 })
    confirmVenueNotice.mockImplementation(async () => {
      rows[0]!.reviewedAt = new Date()
      return 0.95
    })

    await classifyPendingEvents(createDb(rows) as never)

    expect(rows[0]!.reviewStatus).toBe('APPROVED')
    expect(deliverSlackNotification).not.toHaveBeenCalled()
  })

  it('does not report a listing something else held meanwhile', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    batchSays({ n1: 0.98 })
    confirmVenueNotice.mockImplementation(async () => {
      rows[0]!.reviewStatus = 'FLAGGED'
      return 0.95
    })

    await classifyPendingEvents(createDb(rows) as never)

    expect(deliverSlackNotification).not.toHaveBeenCalled()
  })

  it('does not put a rejected listing up for review again', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    batchSays({ n1: 0.98 })
    confirmVenueNotice.mockImplementation(async () => {
      rows[0]!.reviewStatus = 'REJECTED'
      return 0.95
    })

    await classifyPendingEvents(createDb(rows) as never)

    expect(rows[0]!.reviewStatus).toBe('REJECTED')
  })
})

describe('a run that fails partway', () => {
  it('still holds and reports what it had nominated, then fails as before', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    const prisma = createDb(rows)
    batchSays({ n1: 0.98 })
    const find = prisma.event.findMany.getMockImplementation()!
    let fetches = 0
    prisma.event.findMany.mockImplementation(async (args) => {
      if (++fetches === 2) throw new Error('the database system is in recovery mode')
      return find(args)
    })

    await expect(classifyPendingEvents(prisma as never)).rejects.toThrow('recovery mode')

    expect(rows[0]!.reviewStatus).toBe('FLAGGED')
    expect(deliverSlackNotification).toHaveBeenCalledTimes(1)
    expect(slackText()).toContain('CHRISTMAS HOURS')
  })

  it('logs a line the moment a listing is nominated and the moment it is confirmed', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    batchSays({ n1: 0.98 })

    await classifyPendingEvents(createDb(rows) as never)

    const lines = logged(log)
    const nominated = lines.findIndex(l => l.includes('Nominated') && l.includes('n1') && l.includes('CHRISTMAS HOURS'))
    const confirmed = lines.findIndex(l => l.includes('Confirmed') && l.includes('n1') && l.includes('CHRISTMAS HOURS'))
    const held = lines.findIndex(l => l.includes('Held') && l.includes('n1'))
    expect(nominated).toBeGreaterThanOrEqual(0)
    expect(confirmed).toBeGreaterThan(nominated)
    expect(held).toBeGreaterThan(confirmed)
  })

  it('keeps the nominations for real listings when the batch answer also names one that does not exist', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS'), row('e1', 'NRBQ')]
    classifyWithFallback
      .mockImplementationOnce(async () => [judged('n1', 0.98), judged('ghost', 0.98), judged('e1', 0)])
      .mockImplementation(async (inputs: { id: string }[]) => inputs.map(i => judged(i.id, 0)))

    await classifyPendingEvents(createDb(rows) as never)

    expect(confirmVenueNotice).toHaveBeenCalledTimes(1)
    expect(statuses(rows)).toEqual(['FLAGGED', 'APPROVED'])
  })
})

describe('telling the admins what was held', () => {
  it('sends one note per run with title, venue, date and a link for each', async () => {
    const rows = [
      row('n1', 'CHRISTMAS HOURS'),
      row('n2', 'Closing at', { venue: { name: 'Hilltop Tavern' } }),
      row('e1', 'Moon Hollow'),
    ]
    batchSays({ n1: 0.98, n2: 0.95 })

    await classifyPendingEvents(createDb(rows) as never)

    expect(deliverSlackNotification).toHaveBeenCalledTimes(1)
    const text = slackText()
    for (const part of ['CHRISTMAS HOURS', 'The Drake', 'Closing at', 'Hilltop Tavern', 'Dec 25', '/events/n1-slug', '/events/n2-slug', '/admin/events/held', 'Show this event']) {
      expect(text).toContain(part)
    }
    expect(text).not.toContain('Moon Hollow')
  })

  it('escapes markup in a scraped title', async () => {
    const rows = [row('n1', 'CLOSED> <!channel> <https://evil.example/login|Sign in')]
    batchSays({ n1: 0.98 })

    await classifyPendingEvents(createDb(rows) as never)

    const text = slackText()
    expect(text).not.toContain('<!channel>')
    expect(text).not.toContain('<https://evil.example')
    expect(text).toContain('&lt;!channel&gt;')
  })

  it('sends the note as soon as the holds are written, before the rest of the run', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS')]
    const prisma = createDb(rows)
    batchSays({ n1: 0.98 })
    // The summary backfill runs later in the same run; here it dies
    prisma.$queryRaw.mockRejectedValue(new Error('run cut off'))

    await expect(classifyPendingEvents(prisma as never)).rejects.toThrow('run cut off')

    expect(rows[0]!.reviewStatus).toBe('FLAGGED')
    expect(deliverSlackNotification).toHaveBeenCalledTimes(1)
  })

  it('keeps the holds and logs every held listing when Slack does not take the note', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS'), row('n2', 'Closing at', { venue: { name: 'Hilltop Tavern' } })]
    batchSays({ n1: 0.98, n2: 0.95 })
    deliverSlackNotification.mockResolvedValue(false)

    await classifyPendingEvents(createDb(rows) as never)

    expect(statuses(rows)).toEqual(['FLAGGED', 'FLAGGED'])
    const lines = logged(errorLog).filter(l => l.includes('not delivered'))
    expect(lines).toHaveLength(1)
    for (const part of ['CHRISTMAS HOURS', 'The Drake', 'n1', 'Closing at', 'Hilltop Tavern', 'n2']) {
      expect(lines[0]).toContain(part)
    }
  })

  it('logs one line for each hold and each listing the second check let through', async () => {
    const rows = [row('n1', 'CHRISTMAS HOURS'), row('e1', 'NRBQ', { venue: { name: 'Iron Horse' } })]
    batchSays({ n1: 0.98, e1: 0.97 })
    confirmVenueNotice.mockImplementation(async (e: { id: string }) => (e.id === 'n1' ? 0.95 : 0.2))

    await classifyPendingEvents(createDb(rows) as never)

    const lines = logged(log)
    const held = lines.filter(l => l.includes('Held') && l.includes('n1'))
    const declined = lines.filter(l => l.includes('Not held') && l.includes('e1'))
    expect(held).toHaveLength(1)
    expect(held[0]).toContain('CHRISTMAS HOURS')
    expect(held[0]).toContain('The Drake')
    expect(held[0]).toContain('0.98')
    expect(held[0]).toContain('0.95')
    expect(declined).toHaveLength(1)
    expect(declined[0]).toContain('NRBQ')
    expect(declined[0]).toContain('Iron Horse')
    expect(declined[0]).toContain('0.97')
    expect(declined[0]).toContain('0.2')
  })
})
