import { describe, it, expect, vi, beforeEach } from 'vitest'

const personalFeed = vi.fn()
const sendCalendar = vi.fn()
const getRouterParam = vi.fn()
const prisma = { marker: 'prisma' }

vi.mock('../../../../utils/prisma', () => ({ default: prisma }))
vi.mock('../../../../utils/calendar-feed', () => ({ personalFeed }))
vi.mock('../../../../utils/calendar-response', () => ({ sendCalendar }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getRouterParam', getRouterParam)
vi.stubGlobal('getQuery', () => ({ key: 'from-the-query' }))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://aroundhere.live' } }))

type Handler = (event: unknown) => Promise<unknown>
const get = (await import('../calendar.ics.get')).default as unknown as Handler
const head = (await import('../calendar.ics.head')).default as unknown as Handler

beforeEach(() => {
  vi.clearAllMocks()
  getRouterParam.mockImplementation((_event: unknown, name: string) => name === 'key' ? 'key-in-the-path' : undefined)
  sendCalendar.mockReturnValue('sent')
})

describe('the personal calendar address', () => {
  it('builds the feed for the key in the path and sends it as one nothing may store', async () => {
    const feed = { ics: 'x', filename: 'aroundhere-my-events.ics' }
    personalFeed.mockResolvedValue(feed)
    const event = {}

    expect(await get(event)).toBe('sent')
    expect(personalFeed).toHaveBeenCalledWith(prisma, 'key-in-the-path', { siteUrl: 'https://aroundhere.live', now: expect.any(Date) })
    expect(sendCalendar).toHaveBeenCalledWith(event, feed, 'private')
  })

  it('passes on a key that was not found', async () => {
    personalFeed.mockResolvedValue(null)

    await get({})

    expect(sendCalendar).toHaveBeenCalledWith({}, null, 'private')
  })

  it('answers a HEAD request the same way', () => {
    expect(head).toBe(get)
  })
})
