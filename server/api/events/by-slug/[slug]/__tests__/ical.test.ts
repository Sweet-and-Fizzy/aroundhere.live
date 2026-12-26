import { describe, it, expect, vi, beforeEach } from 'vitest'
import { publicListingConditions } from '../../../../../utils/event-query'

const findFirst = vi.fn()
const setHeader = vi.fn()
const getUserSession = vi.fn()

vi.mock('../../../../../utils/prisma', () => ({ default: { event: { findFirst } } }))

let slug: string | undefined

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getRouterParam', () => slug)
vi.stubGlobal('createError', (e: { statusCode: number; message: string }) => Object.assign(new Error(e.message), e))
vi.stubGlobal('setHeader', (_event: unknown, name: string, value: string) => setHeader(name, value))
vi.stubGlobal('getUserSession', getUserSession)
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://aroundhere.live' } }))

const download = (await import('../ical.get')).default as unknown as (event: unknown) => Promise<string>

const row = {
  id: 'evt1',
  slug: 'the-band-2027-01-09',
  title: 'The Band, live',
  startsAt: new Date('2027-01-10T01:00:00Z'),
  endsAt: null,
  startTimeUnknown: false,
  isCancelled: false,
  updatedAt: new Date('2026-12-20T12:00:00Z'),
  summary: 'Folk rock.',
  description: null,
  locationName: null,
  locationAddress: null,
  locationCity: null,
  locationState: null,
  region: { timezone: 'America/New_York' },
  venue: { name: 'The Iron Horse', address: '20 Center St', city: 'Northampton', state: 'MA', postalCode: '01060' },
}

beforeEach(() => {
  vi.clearAllMocks()
  slug = 'the-band-2027-01-09'
  getUserSession.mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } })
})

describe('downloading one event as a calendar file', () => {
  it('writes only plain characters into the file name', async () => {
    findFirst.mockResolvedValue({ ...row, slug: 'a"b\r\nc/d.e_f-9' })

    await download({})

    expect(setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="abcd.e_f-9.ics"')
  })

  it('still serves an event that has not been classified', async () => {
    findFirst.mockResolvedValue(row)

    await download({})

    expect(JSON.stringify(findFirst.mock.lastCall![0].where)).not.toContain('isMusic')
  })

  it('finds the event by the public listing rules, whoever is signed in', async () => {
    findFirst.mockResolvedValue(row)

    await download({})

    const where = findFirst.mock.lastCall![0].where
    expect(where.AND).toContainEqual({ slug: 'the-band-2027-01-09' })
    for (const condition of publicListingConditions()) expect(where.AND).toContainEqual(condition)
  })

  it('is not found when no such listing is open to everyone', async () => {
    findFirst.mockResolvedValue(null)

    await expect(download({})).rejects.toMatchObject({ statusCode: 404 })
  })

  it('returns a one-event calendar as a file download', async () => {
    findFirst.mockResolvedValue(row)

    const ics = await download({})

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(ics).toContain('UID:evt1@aroundhere.live\r\n')
    expect(ics).toContain('SUMMARY:The Band\\, live\r\n')
    expect(ics).toContain('URL:https://aroundhere.live/events/the-band-2027-01-09\r\n')
    // A single event is added to a calendar, not opened as a new one
    expect(ics).not.toContain('X-WR-CALNAME')
    expect(ics).not.toContain('REFRESH-INTERVAL')
    expect(setHeader).toHaveBeenCalledWith('Content-Type', 'text/calendar; charset=utf-8')
    expect(setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="the-band-2027-01-09.ics"')
  })
})
