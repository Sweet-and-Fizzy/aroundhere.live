import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Artist alerts: one email when artists a person follows have shows listed in
// their area that they have not been told about yet. Each show is alerted once
// per person, whenever it became listable and whenever they followed the artist.

// A small stand-in for the database: rows are found through the same
// conditions the job sends, so a condition the job leaves out shows up here
type Row = Record<string, unknown> & { id: string }
type Where = Record<string, unknown>
type Alert = { id: string; userId: string; eventId: string; claimedAt: Date; sentAt: Date | null; skipped: boolean }

const OPS = new Set(['not', 'in', 'gte', 'gt', 'lt', 'lte', 'equals', 'some', 'none', 'is', 'isNot'])
const isOps = (cond: unknown): cond is Where =>
  !!cond && typeof cond === 'object' && !(cond instanceof Date) && Object.keys(cond).every(key => OPS.has(key))
const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b || (a == null && b == null))

function matches(row: Record<string, unknown> | null | undefined, where: Where): boolean {
  if (!row) return false
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true
    if (key === 'AND') return (Array.isArray(cond) ? cond : [cond]).every(w => matches(row, w as Where))
    if (key === 'OR') return (cond as Where[]).some(w => matches(row, w))
    if (key === 'NOT') return !(Array.isArray(cond) ? cond : [cond]).some(w => matches(row, w as Where))
    const value = row[key]
    if (Array.isArray(value)) {
      const list = cond as { some?: Where; none?: Where }
      if (list.some) return value.some(item => matches(item, list.some!))
      if (list.none) return !value.some(item => matches(item, list.none!))
      throw new Error(`The stand-in table needs some or none for "${key}"`)
    }
    if (cond === null || cond instanceof Date || typeof cond !== 'object') return same(value, cond)
    if (!isOps(cond)) return matches(value as Row | null, cond as Where)
    return Object.entries(cond).every(([op, operand]) => {
      if (op === 'is') return matches(value as Row | null, operand as Where)
      if (op === 'isNot') return !matches(value as Row | null, operand as Where)
      if (op === 'equals') return same(value, operand)
      // As in SQL, a null is not "not equal" to anything but null itself
      if (op === 'not') return operand === null ? value != null : value != null && !same(value, operand)
      if (op === 'in') return (operand as unknown[]).some(candidate => same(value, candidate))
      if (value == null) return false
      if (op === 'gte') return (value as Date) >= (operand as Date)
      if (op === 'gt') return (value as Date) > (operand as Date)
      if (op === 'lte') return (value as Date) <= (operand as Date)
      if (op === 'lt') return (value as Date) < (operand as Date)
      throw new Error(`The stand-in table does not know "${op}"`)
    })
  })
}

let users: Row[] = []
let events: Row[] = []
let alerts: Alert[] = []
let nextAlert = 0

const withAlerts = (event: Row) => ({ ...event, artistAlerts: alerts.filter(alert => alert.eventId === event.id) })

// Accounts come back in table order unless the query asks for an order, as in Postgres
const userFindMany = vi.fn(async ({ where, orderBy }: { where: Where; orderBy?: { id?: 'asc' } }) => {
  const found = users.filter(row => matches(row, where)).map(row => ({ ...row }))
  return orderBy?.id === 'asc' ? found.sort((a, b) => a.id.localeCompare(b.id)) : found
})
const userFindFirst = vi.fn(async ({ where }: { where: Where }) => {
  const row = users.find(candidate => matches(candidate, where))
  return row ? { ...row } : null
})
const userUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: Where }) => Object.assign(users.find(row => row.id === where.id)!, data))
// Rows come back in table order unless the query asks for an order, as in Postgres
type OrderBy = Array<Record<string, 'asc' | 'desc'>>
const compare = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() - b.getTime() : String(a).localeCompare(String(b)))
const findEvents = async ({ where, orderBy = [] }: { where: Where; orderBy?: OrderBy }) =>
  events
    .filter(row => matches(withAlerts(row), where))
    .sort((a, b) => orderBy.reduce((result, by) => {
      const [field, direction] = Object.entries(by)[0]!
      return result || compare(a[field], b[field]) * (direction === 'desc' ? -1 : 1)
    }, 0))
    .map(row => withAlerts(row))
const eventFindMany = vi.fn(findEvents)
// Like the real table, one row per account and show: a second claim is left out
const claim = (data: Array<{ userId: string; eventId: string; skipped?: boolean }>) => {
  const made: Alert[] = []
  for (const item of data) {
    if (alerts.some(alert => alert.userId === item.userId && alert.eventId === item.eventId)) continue
    const alert = { id: `al${++nextAlert}`, claimedAt: new Date(), sentAt: null, skipped: false, ...item }
    alerts.push(alert)
    made.push(alert)
  }
  return made
}
const alertCreateManyAndReturn = vi.fn(async ({ data, skipDuplicates }: { data: Parameters<typeof claim>[0]; skipDuplicates?: boolean }) => {
  if (!skipDuplicates) throw new Error('Unique constraint failed')
  // A row for a show that no longer exists fails the whole statement
  if (data.some(item => !events.some(event => event.id === item.eventId))) {
    throw Object.assign(new Error('Foreign key constraint violated'), { code: 'P2003' })
  }
  return claim(data).map(alert => ({ ...alert }))
})
const alertCreateMany = vi.fn(async ({ data, skipDuplicates }: { data: Parameters<typeof claim>[0]; skipDuplicates?: boolean }) => {
  if (!skipDuplicates) throw new Error('Unique constraint failed')
  return { count: claim(data).length }
})
const alertUpdateMany = vi.fn(async ({ where, data }: { where: Where; data: Where }) => {
  const hit = alerts.filter(alert => matches(alert, where))
  hit.forEach(alert => Object.assign(alert, data))
  return { count: hit.length }
})
const alertDeleteMany = vi.fn(async ({ where }: { where: Where }) => {
  const before = alerts.length
  alerts = alerts.filter(alert => !matches(alert, where))
  return { count: before - alerts.length }
})

const sendFavoriteNotificationEmail = vi.fn()
const pauseBetweenSends = vi.fn(async () => {})
const waitToRetry = vi.fn(async () => {})
// The options of the request, or its query string exactly as sent
let query: Record<string, string | string[]> = {}
let rawSearch: string | null = null
const requestUrl = () => {
  const search = new URLSearchParams()
  for (const [name, value] of Object.entries(query)) for (const one of [value].flat()) search.append(name, one)
  return new URL(`http://app:3000/api/cron/favorite-notifications?${rawSearch ?? search}`)
}

vi.mock('../../../utils/prisma', () => ({
  prisma: {
    user: { findMany: userFindMany, findFirst: userFindFirst, update: userUpdate },
    event: { findMany: eventFindMany },
    artistAlert: { createManyAndReturn: alertCreateManyAndReturn, createMany: alertCreateMany, updateMany: alertUpdateMany, deleteMany: alertDeleteMany },
  },
}))
vi.mock('../../../utils/cron-auth', () => ({ verifyCronAuth: vi.fn() }))
vi.mock('../../../utils/email', () => ({ sendFavoriteNotificationEmail }))
vi.mock('../../../utils/email-weekly-blocks', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../utils/email-weekly-blocks')>()),
  pauseBetweenSends,
}))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.mock('../../../utils/artist-alerts', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../utils/artist-alerts')>()),
  waitToRetry,
}))
vi.stubGlobal('getRequestURL', requestUrl)
vi.stubGlobal('createError', (options: { statusCode: number; message: string }) => Object.assign(new Error(options.message), options))

type Results = {
  emailsUnrecorded: number
  claimsReleased: number
  accountsHeldOver: number
  usersProcessed: number
  emailsSent: number
  emailsFailed: number
  emailsWithheld: number
  usersSkipped: number
  showsSent: number
  showsHeldOver: number
  showsSkipped: number
}
const run = (await import('../favorite-notifications.post')).default as unknown as (event: unknown) => Promise<{ success: boolean; dryRun: boolean; options: Record<string, unknown>; results: Results }>

const NOW = new Date('2026-12-23T14:00:00Z')
const DAY = 86_400_000
const pv = { id: 'pv', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', isActive: true, isPublic: true }
const follows = (...ids: string[]) => ids.map(id => ({ artistId: id, artist: { name: `Artist ${id}` } }))

function account(id: string, over: Record<string, unknown> = {}): Row {
  const row = {
    id,
    email: `${id}@example.com`,
    isActive: true,
    emailVerified: true,
    notifyFavoriteArtists: true,
    notificationFrequency: 'daily',
    lastRecommendationSent: null,
    lastNotificationSent: null,
    region: pv,
    favoriteArtists: follows('a1'),
    ...over,
  }
  return { ...row, regionId: (row.region as { id: string } | null)?.id ?? null }
}

function show(id: string, over: Record<string, unknown> = {}): Row {
  return {
    id,
    title: `Show ${id}`,
    slug: `show-${id}`,
    startsAt: new Date(NOW.getTime() + 7 * DAY),
    createdAt: new Date(NOW.getTime() - 2 * 3_600_000),
    startTimeUnknown: false,
    imageUrl: null,
    isMusic: true,
    eventType: 'MUSIC',
    isCancelled: false,
    reviewStatus: 'APPROVED',
    regionId: 'pv',
    region: pv,
    sourceId: 's1',
    source: { notificationsPaused: false },
    locationName: null,
    locationCity: null,
    venue: { name: 'Iron Horse', city: 'Northampton' },
    eventArtists: [{ artistId: 'a1' }],
    ...over,
  }
}

const user = (id: string) => users.find(row => row.id === id)!
const sentTo = (email: string) => sendFavoriteNotificationEmail.mock.calls.filter(call => call[0] === email)
const showsIn = (call: unknown[]) => (call[1] as { events: Array<{ id: string }> }).events.map(event => event.id)
const allShowsSent = () => sendFavoriteNotificationEmail.mock.calls.flatMap(showsIn)
const recorded = (userId: string) => alerts.filter(alert => alert.userId === userId).map(alert => alert.eventId).sort()
const nextDay = () => vi.setSystemTime(new Date(Date.now() + DAY))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  query = {}
  rawSearch = null
  users = [account('u1')]
  events = [show('e1')]
  alerts = []
  nextAlert = 0
  sendFavoriteNotificationEmail.mockResolvedValue({ success: true })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('who gets an artist alert', () => {
  it('writes to an active account with a confirmed address, alerts on, an area and a followed artist', async () => {
    const result = await run({})
    expect(sentTo('u1@example.com')).toHaveLength(1)
    expect(result.results.emailsSent).toBe(1)
    expect(result.success).toBe(true)
  })

  it.each([
    ['is closed', { isActive: false }],
    ['has not confirmed its address', { emailVerified: false }],
    ['turned artist alerts off', { notifyFavoriteArtists: false }],
    ['set notifications to none', { notificationFrequency: 'none' }],
    ['follows no artists', { favoriteArtists: [] }],
    ['has no area', { region: null }],
    ['is in a hidden area', { region: { ...pv, isPublic: false } }],
    ['is in a retired area', { region: { ...pv, isActive: false } }],
    ['is in the holding area', { region: { ...pv, slug: 'other' } }],
  ])('sends nothing to an account that %s', async (_label, over) => {
    users = [account('u1', over)]
    await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(alerts).toEqual([])
    expect(user('u1').lastNotificationSent).toBeNull()
  })

  it('treats an address as confirmed by the same rule as the weekly email', async () => {
    users = [account('u1', { emailVerified: false, lastRecommendationSent: new Date('2026-12-16T13:00:00Z') })]
    await run({})
    expect(sentTo('u1@example.com')).toHaveLength(1)
  })

  it('sends nothing to an account that turned alerts off after the run began', async () => {
    users = [account('u1'), account('u2')]
    sendFavoriteNotificationEmail.mockImplementationOnce(async () => {
      user('u2').notifyFavoriteArtists = false
      return { success: true }
    })
    await run({})
    expect(sentTo('u2@example.com')).toHaveLength(0)
    expect(recorded('u2')).toEqual([])
  })
})

describe('an account that follows other areas too', () => {
  const boston = { ...pv, id: 'boston', name: 'Boston', slug: 'boston' }
  const inBoston = (id: string, over = {}) => show(id, { regionId: 'boston', region: boston, ...over })

  it('is told about shows in each of them, in one email', async () => {
    users = [account('u1', { extraAreas: [{ region: boston }] })]
    events = [show('e1'), inBoston('e2'), show('e3', { regionId: 'nyc', region: { ...pv, id: 'nyc' } })]
    await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledOnce()
    expect(allShowsSent().sort()).toEqual(['e1', 'e2'])
    expect(sendFavoriteNotificationEmail.mock.lastCall![1].severalAreas).toBe(true)
  })

  it('is told nothing about one that is hidden', async () => {
    const hidden = { ...boston, isPublic: false }
    users = [account('u1', { extraAreas: [{ region: hidden }] })]
    events = [inBoston('e2', { region: hidden })]
    await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
  })

  it('has older shows in each of them set aside, and nobody else does', async () => {
    query = { since: '2026-12-22' }
    users = [account('u1', { extraAreas: [{ region: boston }] }), account('u2')]
    events = [inBoston('e2', { createdAt: new Date('2026-12-01T00:00:00Z') })]
    await run({})
    expect(recorded('u1')).toEqual(['e2'])
    expect(recorded('u2')).toEqual([])
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
  })
})

describe('which shows an alert lists', () => {
  it('lists upcoming shows by followed artists in the account\'s area, with what the email needs', async () => {
    events = [show('e1', { imageUrl: 'https://img.test/e1.jpg', eventArtists: [{ artistId: 'a1' }, { artistId: 'zz' }] })]
    await run({})
    const [email, data] = sendFavoriteNotificationEmail.mock.lastCall!
    expect(email).toBe('u1@example.com')
    expect(data.userId).toBe('u1')
    expect(data.moreCount).toBe(0)
    expect(data.severalAreas).toBe(false)
    expect(data.areaSlug).toBe('pioneer-valley')
    expect(data.events).toEqual([expect.objectContaining({
      id: 'e1',
      title: 'Show e1',
      slug: 'show-e1',
      imageUrl: 'https://img.test/e1.jpg',
      timezone: 'America/New_York',
      venue: { name: 'Iron Horse', city: 'Northampton' },
      matchedArtists: ['Artist a1'],
    })])
  })

  it('gives each show the time zone of the area it is in', async () => {
    const chicago = { ...pv, id: 'chi', slug: 'chicago', timezone: 'America/Chicago' }
    users = [account('u1', { region: chicago })]
    events = [show('e1', { regionId: 'chi', region: chicago })]
    await run({})
    expect(sendFavoriteNotificationEmail.mock.lastCall![1].events[0].timezone).toBe('America/Chicago')
  })

  it.each([
    ['is cancelled', { isCancelled: true }],
    ['is waiting for review', { reviewStatus: 'PENDING' }],
    ['is held for a second look', { reviewStatus: 'FLAGGED' }],
    ['is a private event', { eventType: 'PRIVATE' }],
    ['has not been classified', { isMusic: null, eventType: null }],
    ['has already started', { startsAt: new Date(NOW.getTime() - 3_600_000) }],
    ['is in another area', { regionId: 'boston', region: { ...pv, id: 'boston' } }],
    ['is in an area that is still hidden', { region: { ...pv, isPublic: false } }],
    ['comes from a source with alerts paused', { source: { notificationsPaused: true } }],
    ['has no followed artist on the bill', { eventArtists: [{ artistId: 'zz' }] }],
  ])('leaves out a show that %s', async (_label, over) => {
    events = [show('e1', over)]
    await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(alerts).toEqual([])
  })

  it('includes a classified show that was given no type', async () => {
    events = [show('e1', { isMusic: true, eventType: null })]
    await run({})
    expect(allShowsSent()).toEqual(['e1'])
  })

  it('orders shows that start together the same way every time', async () => {
    events = [show('b'), show('a')]
    await run({})
    expect(allShowsSent()).toEqual(['a', 'b'])
  })

  it('includes a show that is not music, and one with no source', async () => {
    events = [show('e1', { isMusic: false, eventType: 'COMEDY' }), show('e2', { sourceId: null, source: null })]
    await run({})
    expect(allShowsSent()).toEqual(['e1', 'e2'])
  })
})

describe('each show is alerted once, and none is missed', () => {
  it('records what it sent and does not send it again', async () => {
    await run({})
    expect(recorded('u1')).toEqual(['e1'])
    expect(alerts[0]!.sentAt).toEqual(NOW)
    expect(user('u1').lastNotificationSent).toEqual(NOW)

    nextDay()
    const second = await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledOnce()
    expect(second.results.emailsSent).toBe(0)
  })

  it('sends only the show listed since, the next day', async () => {
    await run({})
    nextDay()
    events.push(show('e2', { createdAt: new Date() }))
    await run({})
    expect(showsIn(sendFavoriteNotificationEmail.mock.calls[1]!)).toEqual(['e2'])
  })

  it('tells a person about shows already listed when they follow the artist', async () => {
    events = [show('e1'), show('old', { createdAt: new Date(NOW.getTime() - 60 * DAY), eventArtists: [{ artistId: 'a2' }] })]
    await run({})
    expect(allShowsSent()).toEqual(['e1'])

    nextDay()
    user('u1').favoriteArtists = follows('a1', 'a2')
    await run({})
    expect(showsIn(sendFavoriteNotificationEmail.mock.calls[1]!)).toEqual(['old'])
  })

  it('alerts a show approved days after it was created', async () => {
    events = [show('e1', { reviewStatus: 'PENDING', createdAt: new Date(NOW.getTime() - 5 * DAY) })]
    await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()

    nextDay()
    events[0]!.reviewStatus = 'APPROVED'
    await run({})
    expect(allShowsSent()).toEqual(['e1'])
  })

  it('alerts a show whose artist was linked days after it was created', async () => {
    events = [show('e1', { eventArtists: [], createdAt: new Date(NOW.getTime() - 9 * DAY) })]
    await run({})
    nextDay()
    events[0]!.eventArtists = [{ artistId: 'a1' }]
    await run({})
    expect(allShowsSent()).toEqual(['e1'])
  })

  it('sends after a day when the job did not run', async () => {
    vi.setSystemTime(new Date(NOW.getTime() + 3 * DAY))
    await run({})
    expect(allShowsSent()).toEqual(['e1'])
  })

  it('sends again the very next day to an account alerted the day before', async () => {
    await run({})
    // The next run starts a moment earlier in the day than the last one did
    vi.setSystemTime(new Date(NOW.getTime() + DAY - 500))
    events.push(show('e2'))
    await run({})
    expect(allShowsSent()).toEqual(['e1', 'e2'])
  })

  it('keeps each account\'s record apart', async () => {
    users = [account('u1'), account('u2')]
    await run({})
    expect(sentTo('u1@example.com')).toHaveLength(1)
    expect(sentTo('u2@example.com')).toHaveLength(1)
    expect(recorded('u2')).toEqual(['e1'])
  })
})

describe('a long list', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) =>
    show(`e${String(i + 1).padStart(2, '0')}`, { startsAt: new Date(NOW.getTime() + (i + 1) * DAY) }))

  it('lists the soonest twenty, says how many more there are, and sends the rest next time', async () => {
    // The table holds them latest first; the email still lists the soonest first
    const soonestFirst = many(25)
    events = [...soonestFirst].reverse()
    const first = await run({})
    const [, data] = sendFavoriteNotificationEmail.mock.lastCall!
    expect(showsIn(sendFavoriteNotificationEmail.mock.lastCall!)).toEqual(soonestFirst.slice(0, 20).map(event => event.id))
    expect(data.moreCount).toBe(5)
    expect(recorded('u1')).toHaveLength(20)
    expect(first.results).toMatchObject({ showsSent: 20, showsHeldOver: 5 })

    nextDay()
    await run({})
    const second = sendFavoriteNotificationEmail.mock.calls[1]!
    expect(showsIn(second)).toEqual(soonestFirst.slice(20).map(event => event.id))
    expect(second[1].moreCount).toBe(0)

    nextDay()
    await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledTimes(2)
  })

  it('says nothing about more when everything fits', async () => {
    events = many(20)
    await run({})
    expect(sendFavoriteNotificationEmail.mock.lastCall![1].moreCount).toBe(0)
    expect(allShowsSent()).toHaveLength(20)
  })
})

describe('when a send goes wrong', () => {
  it('records nothing when the email could not be sent, reports the run as failed, and sends next time', async () => {
    sendFavoriteNotificationEmail.mockResolvedValueOnce({ success: false, error: new Error('rate limited') })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
    expect(alerts).toEqual([])
    expect(user('u1').lastNotificationSent).toBeNull()

    nextDay()
    await run({})
    expect(showsIn(sendFavoriteNotificationEmail.mock.calls[1]!)).toEqual(['e1'])
    expect(recorded('u1')).toEqual(['e1'])
  })

  it('records nothing when sending throws', async () => {
    sendFavoriteNotificationEmail.mockRejectedValueOnce(new Error('no config'))
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
    expect(alerts).toEqual([])
    expect(user('u1').lastNotificationSent).toBeNull()
  })

  it('records the send before it pauses, so a run stopped during the pause does not send again', async () => {
    let recordedAtPause: unknown
    pauseBetweenSends.mockImplementationOnce(async () => {
      recordedAtPause = { sentAt: alerts[0]?.sentAt, last: user('u1').lastNotificationSent }
      throw new Error('the process was stopped')
    })
    await run({}).catch(() => {})
    expect(recordedAtPause).toEqual({ sentAt: NOW, last: NOW })

    nextDay()
    const second = await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledOnce()
    expect(second.results.claimsReleased).toBe(0)
  })

  it('tries again after a short wait when recording the send fails, and then counts it as sent', async () => {
    alertUpdateMany.mockRejectedValueOnce(new Error('connection lost'))
    const result = await run({})
    expect(waitToRetry).toHaveBeenCalledOnce()
    expect(result.results).toMatchObject({ emailsSent: 1, emailsFailed: 0, emailsUnrecorded: 0 })
    expect(alerts[0]!.sentAt).toEqual(NOW)
    expect(user('u1').lastNotificationSent).toEqual(NOW)

    nextDay()
    await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledOnce()
  })

  it('tries again when only the account\'s last-alert time could not be written', async () => {
    userUpdate.mockRejectedValueOnce(new Error('connection lost'))
    const result = await run({})
    expect(result.results).toMatchObject({ emailsSent: 1, emailsUnrecorded: 0 })
    expect(user('u1').lastNotificationSent).toEqual(NOW)
  })

  it('does not wait or try again when the send was recorded the first time', async () => {
    await run({})
    expect(waitToRetry).not.toHaveBeenCalled()
    expect(alertUpdateMany).toHaveBeenCalledOnce()
  })

  it('counts an email that went but could not be recorded once, as that, and fails the run', async () => {
    users = [account('u1'), account('u2')]
    alertUpdateMany.mockRejectedValueOnce(new Error('connection lost')).mockRejectedValueOnce(new Error('connection lost'))
    const error = await run({}).then(() => new Error('the run did not fail'), e => e as Error & { statusCode: number })
    expect(error).toMatchObject({ statusCode: 500 })
    expect(error.message).toContain('0 failed, 1 sent but not recorded, 1 sent')
    expect(error.message).toContain('account u1')
    expect(sentTo('u2@example.com')).toHaveLength(1)
    expect(pauseBetweenSends).toHaveBeenCalledTimes(2)

    // A second run within the hour leaves the unconfirmed claim alone
    vi.setSystemTime(new Date(NOW.getTime() + 20 * 60_000))
    await run({})
    expect(sentTo('u1@example.com')).toHaveLength(1)
  })

  it('counts an email that could not be recorded towards the most a run sends', async () => {
    users = Array.from({ length: 201 }, (_, i) => account(`u${String(i + 1).padStart(3, '0')}`))
    alertUpdateMany.mockRejectedValueOnce(new Error('connection lost')).mockRejectedValueOnce(new Error('connection lost'))
    await run({}).catch(() => {})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledTimes(200)
  })

  it('reports an error while claiming as that account\'s failure, and sends the shows on a later run', async () => {
    // The claim reaches the table but the reply is lost
    alertCreateManyAndReturn.mockImplementationOnce(async ({ data }) => {
      claim(data)
      throw new Error('connection lost')
    })
    const error = await run({}).then(() => new Error('the run did not fail'), e => e as Error & { statusCode: number })
    expect(error).toMatchObject({ statusCode: 500 })
    expect(error.message).toContain('1 failed')
    expect(error.message).toContain('account u1')
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()

    nextDay()
    const second = await run({})
    expect(second.results.claimsReleased).toBe(1)
    expect(allShowsSent()).toEqual(['e1'])
  })

  it('claims the shows that still exist when one was deleted a moment before', async () => {
    events = [show('e1'), show('e2')]
    eventFindMany.mockImplementationOnce(async (args) => {
      const found = await findEvents(args)
      events = events.filter(event => event.id !== 'e1')
      return found
    })
    const result = await run({})
    expect(allShowsSent()).toEqual(['e2'])
    expect(recorded('u1')).toEqual(['e2'])
    expect(result.results).toMatchObject({ emailsSent: 1, emailsFailed: 0 })
  })

  it('carries on with the other accounts, and pauses after each send', async () => {
    users = [account('u1'), account('u2'), account('u3')]
    sendFavoriteNotificationEmail.mockResolvedValueOnce({ success: false })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
    expect(sentTo('u2@example.com')).toHaveLength(1)
    expect(sentTo('u3@example.com')).toHaveLength(1)
    expect(recorded('u2')).toEqual(['e1'])
    expect(pauseBetweenSends).toHaveBeenCalledTimes(3)
  })

  it('carries on when one account cannot be read', async () => {
    users = [account('u1'), account('u2')]
    userFindFirst.mockRejectedValueOnce(new Error('timeout'))
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
    expect(sentTo('u2@example.com')).toHaveLength(1)
  })

  it('names the account by id, never by address, in what it reports and logs', async () => {
    users = [account('u1'), account('u2')]
    sendFavoriteNotificationEmail.mockResolvedValueOnce({ success: false })
    const error = await run({}).then(() => new Error('the run did not fail'), e => e as Error)
    expect(error.message).toContain('account u1')
    const written = [error.message, ...vi.mocked(console.log).mock.calls.flat(), ...vi.mocked(console.error).mock.calls.flat()].join('\n')
    expect(written).not.toContain('@')

    query = { dryRun: 'true' }
    const dry = await run({})
    expect(JSON.stringify(dry)).not.toContain('@')
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).not.toContain('@')
  })

  it('fails the whole run when the accounts cannot be read at all', async () => {
    userFindMany.mockRejectedValueOnce(new Error('database is down'))
    await expect(run({})).rejects.toMatchObject({ statusCode: 500, message: expect.stringContaining('database is down') })
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
  })

  it('returns a plain success when every send worked', async () => {
    users = [account('u1'), account('u2')]
    await expect(run({})).resolves.toMatchObject({ success: true, results: { emailsSent: 2, emailsFailed: 0 } })
  })
})

describe('two runs at once', () => {
  it('send each show once between them', async () => {
    events = [show('e1'), show('e2')]
    await Promise.all([run({}), run({})])
    expect(allShowsSent().sort()).toEqual(['e1', 'e2'])
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledOnce()
  })

  it('send only the shows the other run has not taken', async () => {
    events = [show('e1'), show('e2')]
    // Another run reads the same list, then takes the first show before this one can
    eventFindMany.mockImplementationOnce(async (args) => {
      const found = await findEvents(args)
      claim([{ userId: 'u1', eventId: 'e1' }])
      return found
    })
    await run({})
    expect(allShowsSent()).toEqual(['e2'])
  })

  it('send nothing when the other run has taken them all', async () => {
    eventFindMany.mockImplementationOnce(async (args) => {
      const found = await findEvents(args)
      claim([{ userId: 'u1', eventId: 'e1' }])
      return found
    })
    const result = await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(result.results.usersSkipped).toBe(1)
    expect(user('u1').lastNotificationSent).toBeNull()
  })

  it('leave the other run\'s shows alone when this one fails to send', async () => {
    events = [show('e1'), show('e2')]
    eventFindMany.mockImplementationOnce(async (args) => {
      const found = await findEvents(args)
      claim([{ userId: 'u1', eventId: 'e1' }])
      return found
    })
    sendFavoriteNotificationEmail.mockResolvedValueOnce({ success: false })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
    expect(recorded('u1')).toEqual(['e1'])
  })
})

describe('mail withheld on the dev server', () => {
  it('is not recorded as sent, and is not a failure', async () => {
    sendFavoriteNotificationEmail.mockResolvedValue({ success: false, withheld: true })
    const result = await run({})
    expect(result.results).toMatchObject({ emailsSent: 0, emailsFailed: 0, emailsWithheld: 1, showsSent: 0 })
    expect(alerts).toEqual([])
    expect(user('u1').lastNotificationSent).toBeNull()
  })
})

describe('a dry run', () => {
  it('sends and records nothing, and counts what it would have sent', async () => {
    events = [show('e1'), show('e2')]
    query = { dryRun: 'true' }
    const result = await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(alerts).toEqual([])
    expect(user('u1').lastNotificationSent).toBeNull()
    expect(result).toMatchObject({ dryRun: true, results: { emailsSent: 1, showsSent: 2 } })
  })

  it('counts no email for an account with nothing waiting', async () => {
    events = []
    query = { dryRun: 'true' }
    const result = await run({})
    expect(result.results).toMatchObject({ emailsSent: 0, usersSkipped: 1 })
  })
})

describe('the first catch-up (?since=)', () => {
  const old = () => show('old', { createdAt: new Date('2026-11-01T00:00:00Z') })

  it('without it, covers every upcoming show however long ago it was listed', async () => {
    events = [old(), show('e1')]
    await run({})
    expect(allShowsSent().sort()).toEqual(['e1', 'old'])
  })

  it('sends only shows listed from that date on, and never sends the older ones later', async () => {
    events = [old(), show('e1')]
    query = { since: '2026-12-20' }
    const result = await run({})
    expect(allShowsSent()).toEqual(['e1'])
    expect(result.results.showsSkipped).toBe(1)
    expect(alerts.find(alert => alert.eventId === 'old')).toMatchObject({ skipped: true, sentAt: null })
    expect(alerts.find(alert => alert.eventId === 'e1')).toMatchObject({ skipped: false, sentAt: NOW })

    nextDay()
    query = {}
    await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledOnce()
  })

  it('sets older shows aside even for an account with nothing new', async () => {
    events = [old()]
    query = { since: '2026-12-20' }
    await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(alerts).toMatchObject([{ eventId: 'old', skipped: true }])
  })

  it('writes nothing on a dry run, and counts what it would set aside', async () => {
    events = [old(), show('e1')]
    query = { since: '2026-12-20', dryRun: 'true' }
    const result = await run({})
    expect(alerts).toEqual([])
    expect(result.results).toMatchObject({ emailsSent: 1, showsSent: 1, showsSkipped: 1 })
  })

  it('sets a show listed the moment before aside', async () => {
    events = [show('e1', { createdAt: new Date('2026-12-20T04:59:59Z') })]
    query = { since: '2026-12-20' }
    const result = await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(result.results.showsSkipped).toBe(1)
  })

  it('sets older shows aside for every account before sending anything, however many accounts there are', async () => {
    users = Array.from({ length: 205 }, (_, i) => account(`u${String(i + 1).padStart(3, '0')}`))
    events = [old(), show('e1')]
    query = { since: '2026-12-20' }
    let setAsideAtFirstSend = -1
    sendFavoriteNotificationEmail.mockImplementationOnce(async () => {
      setAsideAtFirstSend = alerts.filter(alert => alert.skipped).length
      return { success: true }
    })
    const first = await run({})
    expect(setAsideAtFirstSend).toBe(205)
    expect(first.results).toMatchObject({ emailsSent: 200, accountsHeldOver: 5, showsSkipped: 205 })

    sendFavoriteNotificationEmail.mockClear()
    nextDay()
    query = {}
    await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledTimes(5)
    expect(new Set(allShowsSent())).toEqual(new Set(['e1']))
  })

  it('sets aside only what each account would have been sent', async () => {
    const elsewhere = { ...pv, id: 'bos', slug: 'boston' }
    users = [account('u1'), account('u2', { favoriteArtists: follows('a2') }), account('u3', { region: elsewhere }), account('u4', { notifyFavoriteArtists: false }), account('u5', { region: null })]
    events = [old(), show('private', { createdAt: new Date('2026-11-01T00:00:00Z'), eventType: 'PRIVATE' }), show('past', { createdAt: new Date('2026-11-01T00:00:00Z'), startsAt: new Date(NOW.getTime() - DAY) })]
    alerts = [{ id: 'had', userId: 'u1', eventId: 'old', claimedAt: NOW, sentAt: NOW, skipped: false }]
    users.push(account('u6'))
    // An account whose area was retired is not alerted, so nothing is set aside for it
    const retired = { ...pv, id: 'ret', slug: 'retired', isActive: false }
    users.push(account('u7', { region: retired }))
    events.push(show('old-retired', { createdAt: new Date('2026-11-01T00:00:00Z'), regionId: 'ret', region: retired }))
    query = { since: '2026-12-20' }
    const result = await run({})
    expect(alerts.filter(alert => alert.skipped).map(alert => `${alert.userId}:${alert.eventId}`)).toEqual(['u6:old'])
    expect(result.results.showsSkipped).toBe(1)
    expect(alerts.find(alert => alert.id === 'had')).toMatchObject({ skipped: false, sentAt: NOW })
  })

  it('fails the run before sending anything when the older shows cannot be set aside', async () => {
    events = [old(), show('e1')]
    query = { since: '2026-12-20' }
    alertCreateMany.mockRejectedValueOnce(new Error('database is down'))
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
  })

  it('counts a show listed at that very moment as listed since', async () => {
    // Midnight on the 20th where the site is
    events = [show('e1', { createdAt: new Date('2026-12-20T05:00:00Z') })]
    query = { since: '2026-12-20' }
    const result = await run({})
    expect(allShowsSent()).toEqual(['e1'])
    expect(result.results.showsSkipped).toBe(0)
  })
})

describe('the options a run is given', () => {
  it('says in its result which options were in force', async () => {
    expect((await run({})).options).toEqual({ dryRun: false, since: null, accountLimit: 200 })
    query = { token: 'secret', dryRun: 'true', since: '2026-12-20' }
    expect((await run({})).options).toEqual({ dryRun: true, since: '2026-12-20T05:00:00.000Z', accountLimit: 200 })
    query = { dryRun: 'false' }
    expect((await run({})).options).toMatchObject({ dryRun: false })
  })

  it.each([
    ['a dry run spelt another way', { dryRun: '1' }],
    ['a dry run in capitals', { dryRun: 'True' }],
    ['an empty dry run', { dryRun: '' }],
    ['a dry run given twice', { dryRun: ['true', 'false'] }],
    ['an option it does not know', { dry_run: 'true' }],
    ['a misspelt since', { sinc: '2026-12-20' }],
    ['a date it cannot read', { since: 'last week' }],
    ['a date that does not exist', { since: '2026-02-31' }],
    ['a month that does not exist', { since: '2026-13-45' }],
    ['a date written out in words', { since: 'December 20, 2026' }],
    ['a date with a time', { since: '2026-12-20T05:00:00Z' }],
    ['an empty date', { since: '' }],
    ['a date given twice', { since: ['2026-12-20', '2026-12-21'] }],
    ['a date in the future', { since: '2026-12-24' }],
    ['a date years in the future', { since: '2027-12-20' }],
  ])('refuses %s, and sends and records nothing', async (_label, given) => {
    query = given as unknown as Record<string, string>
    await expect(run({})).rejects.toMatchObject({ statusCode: 400 })
    expect(userFindMany).not.toHaveBeenCalled()
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(alerts).toEqual([])
  })
})

describe('the options a run is given, as sent', () => {
  it.each([
    ['__proto__=x'],
    ['constructor=1'],
    ['dryRun'],
    ['dryRun=true&toString=1'],
    ['=x'],
    ['dryRun=true%0A'],
    ['since=%202026-12-20'],
  ])('refuses ?%s', async (search) => {
    rawSearch = search
    await expect(run({})).rejects.toMatchObject({ statusCode: 400 })
    expect(userFindMany).not.toHaveBeenCalled()
  })

  it.each([['token=secret'], ['token=secret&'], ['token=secret&dryRun=false']])('runs on ?%s', async (search) => {
    rawSearch = search
    expect((await run({})).options).toEqual({ dryRun: false, since: null, accountLimit: 200 })
  })

  it('judges whether a date is in the future by the day where the site is', async () => {
    // 8pm Eastern on the 24th: already the 25th in UTC
    vi.setSystemTime(new Date('2026-12-25T01:00:00Z'))
    query = { since: '2026-12-25' }
    await expect(run({})).rejects.toMatchObject({ statusCode: 400 })
    query = { since: '2026-12-24' }
    expect((await run({})).options.since).toBe('2026-12-24T05:00:00.000Z')
    // 1am Eastern on the 25th
    vi.setSystemTime(new Date('2026-12-25T06:00:00Z'))
    query = { since: '2026-12-25' }
    expect((await run({})).options.since).toBe('2026-12-25T05:00:00.000Z')
  })

  it('says which options were in force when the run fails, too', async () => {
    sendFavoriteNotificationEmail.mockResolvedValueOnce({ success: false })
    query = { since: '2026-12-20' }
    const error = await run({}).then(() => new Error('the run did not fail'), e => e as Error)
    expect(error.message).toContain('dryRun=false, since=2026-12-20T05:00:00.000Z, accountLimit=200')
  })
})

describe('the order accounts are taken in', () => {
  it('is by id, so the accounts left for the next run are always the same ones', async () => {
    users = [account('u3'), account('u1'), account('u2')]
    await run({})
    expect(sendFavoriteNotificationEmail.mock.calls.map(call => call[0])).toEqual(['u1@example.com', 'u2@example.com', 'u3@example.com'])
  })
})

describe('a claim left behind by a run that was cut short', () => {
  const left = (minutesAgo: number, over: Partial<Alert> = {}) => {
    alerts = [{ id: 'old1', userId: 'u1', eventId: 'e1', claimedAt: new Date(NOW.getTime() - minutesAgo * 60_000), sentAt: null, skipped: false, ...over }]
  }

  it('is released after an hour, so the show is sent after all', async () => {
    left(61)
    const result = await run({})
    expect(allShowsSent()).toEqual(['e1'])
    expect(result.results.claimsReleased).toBe(1)
    expect(alerts).toMatchObject([{ eventId: 'e1', sentAt: NOW }])
  })

  it('is left alone while it is recent, so a run still under way is not disturbed', async () => {
    left(59)
    const result = await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(result.results.claimsReleased).toBe(0)
    expect(alerts).toMatchObject([{ id: 'old1' }])
  })

  it('is never released once it was sent, or when the show was set aside', async () => {
    left(600, { sentAt: new Date(NOW.getTime() - 600 * 60_000) })
    await run({})
    left(600, { skipped: true })
    await run({})
    expect(sendFavoriteNotificationEmail).not.toHaveBeenCalled()
    expect(alerts).toMatchObject([{ id: 'old1' }])
  })

  it('is not released by a dry run', async () => {
    left(600)
    query = { dryRun: 'true' }
    await run({})
    expect(alerts).toMatchObject([{ id: 'old1' }])
  })
})

describe('a run with a great many accounts to write to', () => {
  const crowd = (count: number) => Array.from({ length: count }, (_, i) => account(`u${String(i + 1).padStart(3, '0')}`))

  it('writes to two hundred, leaves the rest untouched and says so, then writes to the rest next time', async () => {
    users = crowd(205)
    const first = await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledTimes(200)
    expect(first.results).toMatchObject({ emailsSent: 200, accountsHeldOver: 5 })
    expect(new Set(alerts.map(alert => alert.userId)).size).toBe(200)
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain('5 accounts left for the next run')

    sendFavoriteNotificationEmail.mockClear()
    nextDay()
    const second = await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledTimes(5)
    expect(second.results).toMatchObject({ emailsSent: 5, accountsHeldOver: 0 })
  })

  it('counts failed sends towards the two hundred', async () => {
    users = crowd(201)
    sendFavoriteNotificationEmail.mockResolvedValueOnce({ success: false })
    await expect(run({})).rejects.toMatchObject({ statusCode: 500 })
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledTimes(200)
  })

  it('counts mail withheld on the dev server towards the two hundred', async () => {
    users = crowd(201)
    sendFavoriteNotificationEmail.mockResolvedValue({ success: false, withheld: true })
    const result = await run({})
    expect(sendFavoriteNotificationEmail).toHaveBeenCalledTimes(200)
    expect(result.results.accountsHeldOver).toBe(1)
  })

  it('does not count accounts with nothing to send', async () => {
    users = [...crowd(200).map(row => ({ ...row, favoriteArtists: follows('zz') })), account('u999')]
    const result = await run({})
    expect(sentTo('u999@example.com')).toHaveLength(1)
    expect(result.results.accountsHeldOver).toBe(0)
  })

  it('holds a dry run to the same number', async () => {
    users = crowd(205)
    query = { dryRun: 'true' }
    expect((await run({})).results).toMatchObject({ emailsSent: 200, accountsHeldOver: 5 })
  })
})
