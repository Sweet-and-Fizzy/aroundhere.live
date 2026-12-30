import { describe, it, expect, vi, beforeEach } from 'vitest'

// The weekly email follows the account's area. An account with none is sent
// no other area's events: it is asked once to choose an area, then left alone
// until it has one.

// A small stand-in for the users table: rows are selected, re-read and
// updated through the same conditions the cron sends to the database
type Row = Record<string, unknown> & { id: string }
type Where = Record<string, unknown>
let rows: Row[] = []

function matches(row: Record<string, unknown> | null | undefined, where: Where): boolean {
  if (!row) return false
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true
    if (key === 'AND') return (cond as Where[]).every(w => matches(row, w))
    if (key === 'OR') return (cond as Where[]).some(w => matches(row, w))
    if (key === 'NOT') return !matches(row, cond as Where)
    const value = row[key]
    if (key === 'region') {
      const relation = cond as { is?: Where; isNot?: Where }
      if (relation.isNot) return !matches(value as Row | null, relation.isNot)
      return matches(value as Row | null, relation.is ?? (cond as Where))
    }
    if (cond === null) return value === null || value === undefined
    if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime()
    if (typeof cond === 'object') {
      return Object.entries(cond as Where).every(([op, operand]) => {
        if (op === 'not') return operand === null ? value !== null && value !== undefined : value !== operand
        if (op === 'lt') return value instanceof Date && value < (operand as Date)
        throw new Error(`The stand-in table does not know "${op}"`)
      })
    }
    return value === cond
  })
}

const userFindMany = vi.fn(async ({ where, take }: { where: Where; take?: number }) => rows.filter(row => matches(row, where)).slice(0, take).map(row => ({ ...row })))
const userFindUnique = vi.fn(async ({ where }: { where: { id: string } }) => {
  const row = rows.find(candidate => candidate.id === where.id)
  return row ? { ...row } : null
})
const userUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: Where }) => Object.assign(rows.find(row => row.id === where.id)!, data))
const userUpdateMany = vi.fn(async ({ where, data }: { where: Where; data: Where }) => {
  const hit = rows.filter(row => matches(row, where))
  hit.forEach(row => Object.assign(row, data))
  return { count: hit.length }
})
const seed = (...accounts: Array<Record<string, unknown>>) => {
  rows = accounts.map((row, i) => ({ ...row, id: `u${i + 1}`, regionId: (row.region as { id: string } | null)?.id ?? null }))
  return rows
}
const eventFindMany = vi.fn()
const eventGroupBy = vi.fn()
const eventFindFirst = vi.fn()
const attendanceFindMany = vi.fn()
const favoriteVenueFindMany = vi.fn()
const logCreateMany = vi.fn()
const sendRecommendationEmail = vi.fn()
const sendAreaPromptEmail = vi.fn()
let getQuery: () => Record<string, string> = () => ({})
const getUserProfile = vi.fn()
const findCandidateEvents = vi.fn()
const findFavoriteArtistEvents = vi.fn()
const curateMultipleSections = vi.fn()
const curateEvents = vi.fn()

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    user: { findMany: userFindMany, findUnique: userFindUnique, update: userUpdate, updateMany: userUpdateMany },
    event: { findMany: eventFindMany, findFirst: eventFindFirst, groupBy: eventGroupBy, count: vi.fn(async () => 5) },
    userEventAttendance: { findMany: attendanceFindMany },
    userFavoriteVenue: { findMany: favoriteVenueFindMany },
    region: { findUnique: vi.fn(async () => ({ id: 'busy', name: 'Busy', timezone: 'America/New_York' })) },
    recommendationLog: { createMany: logCreateMany },
  },
}))
vi.mock('../../../utils/cron-auth', () => ({ verifyCronAuth: vi.fn() }))
vi.mock('../../../utils/email', () => ({ sendRecommendationEmail, sendAreaPromptEmail }))
vi.mock('../../../utils/email-weekly-blocks', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../utils/email-weekly-blocks')>()),
  pauseBetweenSends: async () => {},
}))
vi.mock('../../../services/recommendations', () => ({
  getUserProfile,
  findCandidateEvents,
  findFavoriteArtistEvents,
  scoreEventsForUser: async (events: unknown[]) => events.map(event => ({ event, score: 0.9, confidence: 0.9, reasons: [], embeddingSimilarity: null })),
  rankRecommendations: (scored: unknown[]) => scored,
}))
vi.mock('../../../services/recommendations/ai-curator', () => ({ curateMultipleSections, curateEvents }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('getQuery', () => getQuery())

const run = (await import('../weekly-recommendations.post')).default as unknown as (event: unknown) => Promise<{
  success: boolean
  results: { emailsSent: number; usersSkipped: number }
}>


const pv = { id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', isActive: true, isPublic: true }
const account = { id: 'u1', email: 'someone@example.com', interestDescription: null, enableRecommendations: true, isActive: true, emailVerified: true, lastRecommendationSent: new Date('2026-12-01T00:00:00Z'), areaPromptSentAt: null as Date | null }
const profile = { id: 'u1', regionId: null, tasteProfileEmbedding: [0.1], attendingEventIds: [], favoriteEventTypes: [] as string[] }
const show = (id: string) => ({ id, title: `Show ${id}`, slug: id, startsAt: new Date(Date.now() + 86_400_000), startTimeUnknown: false, locationName: null, venue: { name: 'Iron Horse' }, artists: [] as Array<{ id: string; name: string }> })
const savedEvent = { eventId: 'saved', status: 'GOING', event: { ...show('saved'), imageUrl: null, locationCity: null, eventArtists: [{ artistId: 'saved-act' }] } }

function sentData() {
  expect(sendRecommendationEmail).toHaveBeenCalledOnce()
  return sendRecommendationEmail.mock.lastCall![1]
}

beforeEach(() => {
  vi.clearAllMocks()
  getQuery = () => ({})
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-23T13:00:00Z'))
  sendRecommendationEmail.mockResolvedValue({ success: true })
  sendAreaPromptEmail.mockResolvedValue({ success: true })
  getUserProfile.mockResolvedValue(profile)
  findFavoriteArtistEvents.mockResolvedValue([])
  findCandidateEvents.mockResolvedValue([])
  curateMultipleSections.mockResolvedValue({ weekend: [], comingUp: [], tokensUsed: 0 })
  curateEvents.mockResolvedValue({ picks: [], tokensUsed: 0 })
  attendanceFindMany.mockResolvedValue([])
  // Activity elsewhere, and a busy region, used to stand in for a missing area
  favoriteVenueFindMany.mockResolvedValue([{ venue: { regionId: 'busy' } }])
  eventGroupBy.mockResolvedValue([{ regionId: 'busy' }])
  eventFindMany.mockResolvedValue([show('e1')])
})

describe('an account with an area', () => {
  beforeEach(() => {
    seed({ ...account, region: pv })
  })

  it("is sent its own area's listings", async () => {
    await run({})
    expect(eventFindMany).toHaveBeenCalledOnce()
    expect(eventFindMany.mock.lastCall![0].where).toMatchObject({ regionId: 'pv', region: { isPublic: true } })
    const data = sentData()
    expect(data.areaName).toBe('Pioneer Valley')
    expect(data.areaSlug).toBe('pioneer-valley')
    expect(data.fullWeekendListings[0].events.map((e: { slug: string }) => e.slug)).toEqual(['e1'])
  })

  it('draws picks and favourite artists from that area only', async () => {
    await run({})
    expect(findFavoriteArtistEvents.mock.lastCall![3]).toEqual(['pv'])
    expect(findCandidateEvents).toHaveBeenCalledTimes(2)
    for (const call of findCandidateEvents.mock.calls) expect(call[4]).toEqual(['pv'])
  })
})

describe('an account that follows other areas too', () => {
  const boston = { ...pv, id: 'boston', name: 'Boston', slug: 'boston' }
  const chicago = { ...pv, id: 'chi', name: 'Chicago', slug: 'chicago', timezone: 'America/Chicago' }
  const hidden = { ...pv, id: 'nyc', name: 'Manhattan', slug: 'manhattan', isPublic: false }

  beforeEach(() => {
    seed({ ...account, region: pv, extraAreas: [{ region: boston }, { region: chicago }, { region: hidden }] })
    eventFindFirst.mockResolvedValue({ id: 'there' })
  })

  it('draws followed artists from all of them together, and picks from each alone, never a hidden one', async () => {
    await run({})
    expect(findFavoriteArtistEvents.mock.lastCall![3]).toEqual(['pv', 'boston', 'chi'])
    expect(findCandidateEvents.mock.calls.map(call => call[4])).toEqual([['pv'], ['pv'], ['boston'], ['chi']])
  })

  const pick = (id: string, title = `Show ${id}`) => ({ event: { ...show(id), title }, explanation: '', score: 0.8 })

  it('gives each of the others its own picks, up to three, beside the ones nearby', async () => {
    findCandidateEvents.mockImplementation(async (_from, _to, _not, _limit, [area]: string[]) => [show(`in-${area}`)])
    curateMultipleSections.mockResolvedValue({ weekend: [pick('near')], comingUp: [], tokensUsed: 0 })
    curateEvents.mockImplementation(async ([first]: Array<{ event: { id: string } }>) => ({ picks: [pick(first!.event.id)], tokensUsed: 5 }))
    await run({})
    const data = sentData()
    expect(data.weekendPicks.map((p: { event: { id: string } }) => p.event.id)).toEqual(['near'])
    expect(data.otherAreas.map((area: { name: string; picks: Array<{ event: { id: string } }> }) => [area.name, area.picks.map(p => p.event.id)])).toEqual([['Boston', ['in-boston']], ['Chicago', ['in-chi']]])
    expect(curateEvents.mock.calls.map(call => call[2])).toEqual([{ maxPicks: 3, sectionType: 'other_area' }, { maxPicks: 3, sectionType: 'other_area' }])
    // They are recorded as sent, like the rest
    expect(logCreateMany.mock.lastCall![0].data.map((log: { eventId: string; recommendationType: string }) => [log.eventId, log.recommendationType]))
      .toEqual([['near', 'AI_WEEKEND_PICK'], ['in-boston', 'AI_OTHER_AREA'], ['in-chi', 'AI_OTHER_AREA']])
  })

  it('does not pick a show elsewhere that is already picked nearer home', async () => {
    const by = (id: string, artist: string) => ({ ...show(id), title: 'Open Mic', artists: [{ id: artist, name: artist }] })
    // On the bill nearby, saved nearby, and an unrelated night with the same title
    findCandidateEvents.mockImplementation(async (_from, _to, _not, _limit, [area]: string[]) => area === 'boston' ? [by('b1', 'touring'), by('b2', 'saved-act'), by('b3', 'someone-else')] : area === 'pv' ? [by('near', 'touring')] : [])
    curateMultipleSections.mockResolvedValue({ weekend: [{ ...pick('near'), event: by('near', 'touring') }], comingUp: [], tokensUsed: 0 })
    attendanceFindMany.mockResolvedValue([savedEvent])
    await run({})
    expect(curateEvents.mock.calls.map(call => (call[0] as Array<{ event: { id: string } }>).map(r => r.event.id))).toEqual([['b3']])
  })

  // What the other areas' picks are chosen from
  const offered = () => curateEvents.mock.calls.map(call => (call[0] as Array<{ event: { id: string } }>).map(r => r.event.id))
  const inBoston = (...events: unknown[]) => findCandidateEvents.mockImplementation(async (_from, _to, _not, _limit, [area]: string[]) => area === 'boston' ? events : [])

  it('does not pick a followed artist elsewhere, however far down the bill they were', async () => {
    findFavoriteArtistEvents.mockResolvedValue([{ event: show('fav'), matchedArtists: ['Fourth'], matchedArtistIds: ['fourth'] }])
    inBoston({ ...show('b1'), artists: [{ id: 'fourth', name: 'Fourth' }] }, { ...show('b2'), title: 'Other' })
    await run({})
    expect(offered()).toEqual([['b2']])
  })

  it('goes by title for a show with no artists listed', async () => {
    attendanceFindMany.mockResolvedValue([{ ...savedEvent, event: { ...savedEvent.event, title: 'A Touring Play', eventArtists: [] } }])
    inBoston({ ...show('b1'), title: ' a touring play' }, { ...show('b2'), title: 'Another Play' })
    await run({})
    expect(offered()).toEqual([['b2']])
  })

  it('still picks someone whose saved show is months away', async () => {
    attendanceFindMany.mockResolvedValue([{ ...savedEvent, event: { ...savedEvent.event, startsAt: new Date('2027-06-01T00:00:00Z') } }])
    inBoston({ ...show('b1'), artists: [{ id: 'saved-act', name: 'Act' }] })
    await run({})
    expect(offered()).toEqual([['b1']])
  })

  it('shares about a dozen places between them when there are many', async () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ region: { ...pv, id: `r${i}`, name: `Area ${i}`, slug: `area-${i}` } }))
    seed({ ...account, region: pv, extraAreas: many })
    findCandidateEvents.mockImplementation(async (_from, _to, _not, _limit, [area]: string[]) => [show(`in-${area}`)])
    await run({})
    expect(curateEvents.mock.calls.map(call => call[2].maxPicks)).toEqual([2, 2, 2, 2, 2, 2])
  })

  it('still shows picks for later on where this week is empty, with no link', async () => {
    findCandidateEvents.mockImplementation(async (_from, _to, _not, _limit, [area]: string[]) => area === 'chi' ? [show('in-chi')] : [])
    curateEvents.mockResolvedValue({ picks: [pick('in-chi')], tokensUsed: 0 })
    eventFindFirst.mockResolvedValue(null)
    await run({})
    expect(sentData().otherAreas).toEqual([{ name: 'Chicago', path: null, picks: [expect.objectContaining({ explanation: '' })] }])
  })

  it('picks nothing for someone with no taste profile, and still links', async () => {
    getUserProfile.mockResolvedValue({ ...profile, tasteProfileEmbedding: null })
    await run({})
    expect(findCandidateEvents).not.toHaveBeenCalled()
    expect(sentData().otherAreas).toHaveLength(2)
  })

  it("lists the week's events for its own area alone", async () => {
    await run({})
    expect(eventFindMany).toHaveBeenCalledOnce()
    expect(eventFindMany.mock.lastCall![0].where).toMatchObject({ regionId: 'pv' })
    expect(sentData().areaName).toBe('Pioneer Valley')
  })

  it('links to the same week in each of the others', async () => {
    await run({})
    expect(sentData().otherAreas).toEqual([
      { name: 'Boston', path: '/?regions=boston&dateStart=2026-12-23&dateEnd=2026-12-30', picks: [] },
      { name: 'Chicago', path: '/?regions=chicago&dateStart=2026-12-23&dateEnd=2026-12-30', picks: [] },
    ])
  })

  it('still writes when only the others have something on', async () => {
    eventFindMany.mockResolvedValue([])
    await run({})
    expect(sentData().fullWeekendListings).toEqual([])
    expect(sentData().otherAreas).toHaveLength(2)
  })

  it('counts only events of the kinds the person wants, and none still to be sorted', async () => {
    await run({})
    expect(eventFindFirst.mock.lastCall![0].where.AND).toEqual([{ isMusic: { not: null } }])
    seed({ ...account, region: pv, extraAreas: [{ region: boston }] })
    getUserProfile.mockResolvedValue({ ...profile, favoriteEventTypes: ['COMEDY'] })
    await run({})
    expect(eventFindFirst.mock.lastCall![0].where.AND).toEqual([{ isMusic: { not: null } }, { OR: [{ isMusic: true }, { eventType: { in: ['COMEDY'] } }] }])
  })

  it('does not write when none of them has anything on', async () => {
    eventFindMany.mockResolvedValue([])
    eventFindFirst.mockResolvedValue(null)
    await run({})
    expect(sendRecommendationEmail).not.toHaveBeenCalled()
  })

  it('does not link to one with nothing on that week', async () => {
    eventFindFirst.mockImplementation(async ({ where }: { where: { regionId: string } }) => (where.regionId === 'chi' ? { id: 'there' } : null))
    await run({})
    expect(sentData().otherAreas.map((area: { name: string }) => area.name)).toEqual(['Chicago'])
    // Still named as one the picks come from
    expect(sentData().alsoCovers).toEqual(['Boston', 'Chicago'])
  })
})

describe.each([
  ['no region', null],
  ['a hidden region', { ...pv, id: 'boston', name: 'Boston', slug: 'boston', isPublic: false }],
  ['a retired region', { ...pv, isActive: false }],
  ['the holding region', { ...pv, id: 'other', name: 'Other', slug: 'other' }],
])('an account with %s', (_label, region) => {
  beforeEach(() => {
    seed({ ...account, areaPromptSentAt: null, region })
  })

  it('is asked to choose an area, and is not sent the weekly email', async () => {
    const result = await run({})

    expect(result.results.emailsSent).toBe(1)
    expect(sendAreaPromptEmail).toHaveBeenCalledOnce()
    expect(sendAreaPromptEmail.mock.lastCall![0]).toBe('someone@example.com')
    expect(sendRecommendationEmail).not.toHaveBeenCalled()
  })

  it('never looks for a region to stand in for the missing one', async () => {
    await run({})
    expect(eventFindMany).not.toHaveBeenCalled()
    expect(eventGroupBy).not.toHaveBeenCalled()
    expect(favoriteVenueFindMany).not.toHaveBeenCalled()
    expect(findCandidateEvents).not.toHaveBeenCalled()
    expect(findFavoriteArtistEvents).not.toHaveBeenCalled()
    expect(curateMultipleSections).not.toHaveBeenCalled()
  })

  it('still lists the events the person saved', async () => {
    attendanceFindMany.mockResolvedValue([savedEvent])
    await run({})
    expect(sendAreaPromptEmail.mock.lastCall![1].upcomingAttendanceEvents.map((e: { slug: string }) => e.slug)).toEqual(['saved'])
  })
})

const NOW = new Date('2026-12-23T13:00:00Z')
const lastWeek = new Date('2026-12-16T13:00:00Z')
const yesterday = new Date('2026-12-22T13:00:00Z')
const hidden = { ...pv, id: 'boston', slug: 'boston', isPublic: false }

describe('asking an account with no area to choose one', () => {
  it('writes once to an account that has never been emailed, and records only that it asked', async () => {
    const [row] = seed({ ...account, lastRecommendationSent: null, region: null })
    await run({})

    expect(sendAreaPromptEmail).toHaveBeenCalledOnce()
    expect(row).toMatchObject({ areaPromptSentAt: NOW, lastRecommendationSent: null })
    expect(userUpdate).not.toHaveBeenCalled()
  })

  it('writes once to a subscriber whose area has since been hidden or retired, leaving its last weekly date alone', async () => {
    const [row] = seed({ ...account, lastRecommendationSent: yesterday, region: hidden })
    await run({})

    expect(sendAreaPromptEmail).toHaveBeenCalledOnce()
    expect(row).toMatchObject({ areaPromptSentAt: NOW, lastRecommendationSent: yesterday })
  })

  it('does not write again once it has asked, and leaves the account as it was', async () => {
    const [row] = seed({ ...account, areaPromptSentAt: lastWeek, region: null })
    const result = await run({})

    expect(sendAreaPromptEmail).not.toHaveBeenCalled()
    expect(sendRecommendationEmail).not.toHaveBeenCalled()
    expect(row).toMatchObject({ areaPromptSentAt: lastWeek })
    expect(logCreateMany).not.toHaveBeenCalled()
    expect(result.results).toMatchObject({ emailsSent: 0 })
  })

  it('forgets that it asked when the email could not be sent, so it is tried again', async () => {
    sendAreaPromptEmail.mockResolvedValue({ success: false })
    const [row] = seed({ ...account, region: null })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500, message: '1 of 1 accounts did not get their email. 0 sent.' })

    expect(row!.areaPromptSentAt).toBeNull()
  })

  it('forgets that it asked when the email could not be put together, so it is tried again', async () => {
    attendanceFindMany.mockRejectedValue(new Error('database gone'))
    const [row] = seed({ ...account, region: null })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500, message: '1 of 1 accounts did not get their email. 0 sent.' })

    expect(sendAreaPromptEmail).not.toHaveBeenCalled()
    expect(row!.areaPromptSentAt).toBeNull()
  })

  it('forgets that it asked when sending throws, so it is tried again', async () => {
    sendAreaPromptEmail.mockRejectedValue(new Error('mail gone'))
    const [row] = seed({ ...account, region: null })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500, message: '1 of 1 accounts did not get their email. 0 sent.' })

    expect(row!.areaPromptSentAt).toBeNull()
  })

  it('sends nothing to an account that chose an area a moment before it was to be asked', async () => {
    const [row] = seed({ ...account, region: null })
    // The area is saved between this run's read of the account and its claim
    userFindUnique.mockImplementationOnce(async () => {
      const seen = { ...row! }
      Object.assign(row!, { region: pv, regionId: 'pv' })
      return seen
    })
    await run({})

    expect(sendAreaPromptEmail).not.toHaveBeenCalled()
    expect(row!.areaPromptSentAt).toBeNull()
  })

  it('marks the account as asked before the email goes, so a second run at the same moment sends nothing', async () => {
    const [row] = seed({ ...account, region: null })
    let duringSend: unknown
    sendAreaPromptEmail.mockImplementation(async () => {
      duringSend = row!.areaPromptSentAt
      return { success: true }
    })
    await run({})
    expect(duringSend).toEqual(NOW)
  })

  it('sends nothing when another run got to the account first', async () => {
    const [row] = seed({ ...account, region: null })
    // The other run claims the account between this run's read and its own claim
    userFindUnique.mockImplementationOnce(async () => {
      const seen = { ...row! }
      row!.areaPromptSentAt = new Date('2026-12-23T12:59:59Z')
      return seen
    })
    const result = await run({})

    expect(sendAreaPromptEmail).not.toHaveBeenCalled()
    expect(row!.areaPromptSentAt).toEqual(new Date('2026-12-23T12:59:59Z'))
    expect(result.results).toMatchObject({ emailsSent: 0, usersSkipped: 1 })
  })

  it('sends one email, not two, when two runs overlap', async () => {
    seed({ ...account, region: null })
    await Promise.all([run({}), run({})])
    expect(sendAreaPromptEmail).toHaveBeenCalledOnce()
  })

  it('sends nothing on a dry run', async () => {
    getQuery = () => ({ dryRun: 'true' })
    const [row] = seed({ ...account, region: null })
    await run({})
    expect(sendAreaPromptEmail).not.toHaveBeenCalled()
    expect(row!.areaPromptSentAt).toBeNull()
  })
})

describe('an account that changes while the run is under way', () => {
  it('gets the weekly email, not the request, when it chose an area after the run began', async () => {
    const [row] = seed({ ...account, region: null })
    userFindUnique.mockImplementationOnce(async () => ({ ...Object.assign(row!, { region: pv, regionId: 'pv' }) }))
    await run({})

    expect(sendAreaPromptEmail).not.toHaveBeenCalled()
    expect(sentData().areaName).toBe('Pioneer Valley')
  })

  it('gets the request, not the weekly email, when its area was hidden after the run began', async () => {
    const [row] = seed({ ...account, region: pv })
    userFindUnique.mockImplementationOnce(async () => ({ ...Object.assign(row!, { region: hidden, regionId: 'boston' }) }))
    await run({})

    expect(sendRecommendationEmail).not.toHaveBeenCalled()
    expect(sendAreaPromptEmail).toHaveBeenCalledOnce()
  })

  it('gets nothing when it unsubscribed or was closed after the run began', async () => {
    for (const change of [{ enableRecommendations: false }, { isActive: false }]) {
      vi.clearAllMocks()
      const [row] = seed({ ...account, region: pv })
      userFindUnique.mockImplementationOnce(async () => ({ ...Object.assign(row!, change) }))
      await run({})
      expect(sendRecommendationEmail).not.toHaveBeenCalled()
      expect(sendAreaPromptEmail).not.toHaveBeenCalled()
    }
  })
})

describe('who the scheduled run writes to', () => {
  const emailed = () => [
    ...sendRecommendationEmail.mock.calls.map(call => `weekly:${call[0]}`),
    ...sendAreaPromptEmail.mock.calls.map(call => `prompt:${call[0]}`),
  ].sort()

  it('picks the right accounts, and the right email for each, out of a mixed table', async () => {
    const row = (email: string, extra: Record<string, unknown>) => ({ ...account, email, ...extra })
    seed(
      row('due@x.test', { region: pv, lastRecommendationSent: lastWeek }),
      row('first-time@x.test', { region: pv, lastRecommendationSent: null }),
      row('emailed-yesterday@x.test', { region: pv, lastRecommendationSent: yesterday }),
      row('unsubscribed@x.test', { region: pv, enableRecommendations: false }),
      row('closed@x.test', { region: pv, isActive: false }),
      row('unconfirmed-new@x.test', { region: pv, emailVerified: false, lastRecommendationSent: null }),
      row('unconfirmed-but-emailed-before@x.test', { region: pv, emailVerified: false, lastRecommendationSent: lastWeek }),
      row('no-area@x.test', { region: null, lastRecommendationSent: null }),
      row('no-area-emailed-yesterday@x.test', { region: null, lastRecommendationSent: yesterday }),
      row('area-hidden@x.test', { region: hidden, lastRecommendationSent: lastWeek }),
      row('area-retired@x.test', { region: { ...pv, isActive: false }, lastRecommendationSent: lastWeek }),
      row('holding-area@x.test', { region: { ...pv, id: 'other', slug: 'other' }, lastRecommendationSent: lastWeek }),
      row('no-area-already-asked@x.test', { region: null, areaPromptSentAt: lastWeek }),
      row('no-area-unconfirmed@x.test', { region: null, emailVerified: false, lastRecommendationSent: null }),
      row('no-area-unsubscribed@x.test', { region: null, enableRecommendations: false }),
    )
    await run({})

    expect(emailed()).toEqual([
      'prompt:area-hidden@x.test',
      'prompt:area-retired@x.test',
      'prompt:holding-area@x.test',
      'prompt:no-area-emailed-yesterday@x.test',
      'prompt:no-area@x.test',
      'weekly:due@x.test',
      'weekly:first-time@x.test',
      'weekly:unconfirmed-but-emailed-before@x.test',
    ])
  })

  it('writes to nobody the next day', async () => {
    seed(
      { ...account, email: 'due@x.test', region: pv, lastRecommendationSent: lastWeek },
      { ...account, email: 'no-area@x.test', region: null, lastRecommendationSent: null },
    )
    await run({})
    vi.clearAllMocks()
    vi.setSystemTime(new Date('2026-12-24T13:00:00Z'))
    await run({})
    expect(emailed()).toEqual([])
  })
})

describe('a real weekly email', () => {
  it('forgets an earlier request to choose an area, so losing the area again asks once more', async () => {
    const [row] = seed({ ...account, areaPromptSentAt: lastWeek, region: pv })
    await run({})
    expect(row).toMatchObject({ lastRecommendationSent: NOW, areaPromptSentAt: null })
  })

  it('asks again after an area was hidden, published and hidden again', async () => {
    const [row] = seed({ ...account, lastRecommendationSent: null, region: hidden })
    await run({})
    expect(sendAreaPromptEmail).toHaveBeenCalledTimes(1)

    Object.assign(row!, { region: pv, regionId: 'pv' })
    vi.setSystemTime(new Date('2026-12-30T13:00:00Z'))
    await run({})
    expect(sendRecommendationEmail).toHaveBeenCalledTimes(1)

    Object.assign(row!, { region: hidden, regionId: 'boston' })
    vi.setSystemTime(new Date('2027-01-06T13:00:00Z'))
    await run({})
    expect(sendAreaPromptEmail).toHaveBeenCalledTimes(2)
  })
})

describe('a test send to one named account (?userId=)', () => {
  beforeEach(() => {
    getQuery = () => ({ userId: 'u1' })
  })

  it('goes ahead inside the weekly cooldown and for an unconfirmed address', async () => {
    seed({ ...account, region: pv, lastRecommendationSent: yesterday, emailVerified: false })
    await run({})
    expect(sendRecommendationEmail).toHaveBeenCalledOnce()
  })

  it('sends the request to choose an area again, though it was sent before', async () => {
    const [row] = seed({ ...account, region: null, areaPromptSentAt: lastWeek })
    await run({})
    expect(sendAreaPromptEmail).toHaveBeenCalledOnce()
    expect(row!.areaPromptSentAt).toEqual(NOW)
  })

  it('puts the earlier date back when that repeat request could not be sent', async () => {
    sendAreaPromptEmail.mockResolvedValue({ success: false })
    const [row] = seed({ ...account, region: null, areaPromptSentAt: lastWeek })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500, message: '1 of 1 accounts did not get their email. 0 sent.' })
    expect(row!.areaPromptSentAt).toEqual(lastWeek)
  })

  it('still sends nothing to an account that unsubscribed or was closed', async () => {
    for (const change of [{ enableRecommendations: false }, { isActive: false }]) {
      seed({ ...account, region: pv, ...change })
      await run({})
      seed({ ...account, region: null, ...change })
      await run({})
    }
    expect(sendRecommendationEmail).not.toHaveBeenCalled()
    expect(sendAreaPromptEmail).not.toHaveBeenCalled()
  })

  it('writes to that account only', async () => {
    seed({ ...account, region: pv }, { ...account, email: 'other@x.test', region: pv })
    await run({})
    expect(sendRecommendationEmail.mock.calls.map(call => call[0])).toEqual(['someone@example.com'])
  })

  it("still keeps to the account's area, and sends no listings without one", async () => {
    seed({ ...account, region: null })
    await run({})
    expect(sendRecommendationEmail).not.toHaveBeenCalled()
    expect(eventFindMany).not.toHaveBeenCalled()
  })
})

describe('the welcome in the first weekly email', () => {
  it('is still there for an account that was asked to choose an area first', async () => {
    const [row] = seed({ ...account, lastRecommendationSent: null, areaPromptSentAt: lastWeek, region: pv })
    await run({})

    const data = sentData()
    expect(data.areaName).toBe('Pioneer Valley')
    expect(data.fullWeekendListings[0].events.map((e: { slug: string }) => e.slug)).toEqual(['e1'])
    expect(data.isFirstEmail).toBe(true)
    expect(row!.lastRecommendationSent).toEqual(NOW)
  })

  it('is not repeated after a real weekly email', async () => {
    seed({ ...account, region: pv })
    await run({})
    expect(sentData().isFirstEmail).toBe(false)
  })
})

describe('the two lists of picks', () => {
  beforeEach(() => { seed({ ...account, region: pv }) })

  it('do not both list a weekly event', async () => {
    const at = (id: string, title: string) => ({ ...show(id), title, venue: { id: 'v1', name: 'Iron Horse' } })
    findCandidateEvents
      .mockResolvedValueOnce([at('fri', 'Bachata Night')])
      .mockResolvedValueOnce([at('next-fri', 'Bachata Night'), at('other', 'Trivia')])
    await run({})
    const [weekend, comingUp] = curateMultipleSections.mock.lastCall! as Array<Array<{ event: { id: string } }>>
    expect(weekend!.map(e => e.event.id)).toEqual(['fri'])
    expect(comingUp!.map(e => e.event.id)).toEqual(['other'])
  })

  it('leave no gap after the weekend', async () => {
    await run({})
    const [weekend, comingUp] = findCandidateEvents.mock.calls as Array<[Date, Date]>
    expect(comingUp![0].getTime() - weekend![1].getTime()).toBe(1)
  })
})

describe('the kinds of event listed', () => {
  const week = [
    { ...show('band'), eventType: 'MUSIC', isMusic: true },
    { ...show('comic'), eventType: 'COMEDY', isMusic: false },
    { ...show('quiz'), eventType: 'GAMES', isMusic: false },
  ]
  const slugs = () => sentData().fullWeekendListings.flatMap((d: { events: { slug: string }[] }) => d.events.map(e => e.slug))

  beforeEach(() => {
    seed({ ...account, region: pv })
    eventFindMany.mockResolvedValue(week)
  })

  it('is every kind but private for someone who has chosen none', async () => {
    await run({})
    expect(slugs()).toEqual(['band', 'comic', 'quiz'])
    expect(sentData().otherKinds).toBeNull()
    const { where } = eventFindMany.mock.lastCall![0]
    expect(where.OR).toEqual([{ eventType: null }, { eventType: { not: 'PRIVATE' } }])
    expect(where).toMatchObject({ isCancelled: false, reviewStatus: 'APPROVED', region: { isPublic: true } })
  })

  it('follows the kinds someone chose, and mentions the rest', async () => {
    getUserProfile.mockResolvedValue({ ...profile, favoriteEventTypes: ['COMEDY'] })
    await run({})
    expect(slugs()).toEqual(['band', 'comic'])
    expect(sentData().otherKinds).toEqual({
      text: 'Also this week: Games (1).',
      path: '/?regions=pioneer-valley&types=GAMES&dateStart=2026-12-23&dateEnd=2026-12-30',
    })
  })

  it('sends nothing when only kinds they did not choose are on', async () => {
    getUserProfile.mockResolvedValue({ ...profile, favoriteEventTypes: ['FILM'] })
    eventFindMany.mockResolvedValue(week.slice(1))
    await run({})
    expect(sendRecommendationEmail).not.toHaveBeenCalled()
  })
})

describe('how many people a run reaches', () => {
  it('is everyone due, past a hundred', async () => {
    seed(...Array.from({ length: 130 }, (_, i) => ({ ...account, email: `person${i}@example.com`, region: pv })))
    const { results } = await run({})
    expect(results.emailsSent).toBe(130)
  })

  it('is fewer only when asked', async () => {
    seed(...Array.from({ length: 5 }, () => ({ ...account, region: pv })))
    getQuery = () => ({ limit: '2' })
    expect((await run({})).results.emailsSent).toBe(2)
  })

  it('fails out loud when the run breaks, so the monitor reports it', async () => {
    userFindMany.mockRejectedValueOnce(new Error('database down'))
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
  })
})

describe('a run that goes wrong partway', () => {
  it('reaches everyone it can, then fails out loud, naming nobody', async () => {
    seed({ ...account, region: pv }, { ...account, email: 'second@example.com', region: pv }, { ...account, region: pv })
    getUserProfile.mockResolvedValueOnce(profile).mockRejectedValueOnce(new Error('database away'))
    const error = await run({}).then(() => null, (e: Error & { statusCode: number }) => e)
    expect(error).toMatchObject({ statusCode: 500, message: '1 of 3 accounts did not get their email. 2 sent.' })
    expect(sendRecommendationEmail).toHaveBeenCalledTimes(2)
  })

  it('leaves an account due when its email was not sent', async () => {
    const [row] = seed({ ...account, areaPromptSentAt: null, region: pv })
    for (const outcome of [() => Promise.resolve({ success: false }), () => Promise.reject(new Error('mail down'))]) {
      sendRecommendationEmail.mockImplementationOnce(outcome)
      await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
      expect(row!.lastRecommendationSent).toEqual(account.lastRecommendationSent)
    }
  })

  it('does not write twice to someone whose email went but could not be logged', async () => {
    const [row] = seed({ ...account, region: pv })
    findFavoriteArtistEvents.mockResolvedValue([{ event: show('fav'), matchedArtists: ['A Band'], matchedArtistIds: [] }])
    logCreateMany.mockRejectedValueOnce(new Error('database away'))
    // It did get its email, so it is not reported as missed
    expect((await run({})).results).toMatchObject({ emailsSent: 1, emailsFailed: 0 })
    expect(row!.lastRecommendationSent).toEqual(new Date('2026-12-23T13:00:00Z'))
  })

  it('sends one email when two runs overlap', async () => {
    seed({ ...account, region: pv }, { ...account, region: pv })
    await Promise.all([run({}), run({})])
    expect(sendRecommendationEmail).toHaveBeenCalledTimes(2)
  })
})

it("lists events to the end of the last day in the area's own time", async () => {
  seed({ ...account, region: pv })
  await run({})
  expect(eventFindMany.mock.lastCall![0].where.startsAt.lte).toEqual(new Date('2026-12-31T04:59:59.999Z'))
})

describe('mail withheld on the dev server', () => {
  const withheld = { success: false, withheld: true }

  it('does not record the week as sent, and is not a failure', async () => {
    sendRecommendationEmail.mockResolvedValue(withheld)
    const [row] = seed({ ...account, lastRecommendationSent: lastWeek, areaPromptSentAt: lastWeek, region: pv })
    findFavoriteArtistEvents.mockResolvedValue([{ event: show('fav'), matchedArtists: ['Someone'], matchedArtistIds: [] }])
    const result = await run({})

    expect(sendRecommendationEmail).toHaveBeenCalledOnce()
    expect(row).toMatchObject({ lastRecommendationSent: lastWeek, areaPromptSentAt: lastWeek })
    expect(userUpdate).not.toHaveBeenCalled()
    expect(logCreateMany).not.toHaveBeenCalled()
    expect(result.results).toMatchObject({ emailsSent: 0, emailsFailed: 0, emailsWithheld: 1, errors: [] })
  })

  it('does not record that an account was asked to choose an area, and is not a failure', async () => {
    sendAreaPromptEmail.mockResolvedValue(withheld)
    const [row] = seed({ ...account, region: null })
    const result = await run({})

    expect(sendAreaPromptEmail).toHaveBeenCalledOnce()
    expect(row!.areaPromptSentAt).toBeNull()
    expect(result.results).toMatchObject({ emailsSent: 0, emailsFailed: 0, emailsWithheld: 1, errors: [] })
  })
})
