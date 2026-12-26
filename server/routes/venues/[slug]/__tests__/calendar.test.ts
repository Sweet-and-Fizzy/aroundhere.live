import { describe, it, expect, vi, beforeEach } from 'vitest'

const venueFeed = vi.fn()
const sendCalendar = vi.fn()
const getRouterParam = vi.fn()
const prisma = { marker: 'prisma' }

vi.mock('../../../../utils/prisma', () => ({ default: prisma }))
vi.mock('../../../../utils/calendar-feed', () => ({ venueFeed }))
vi.mock('../../../../utils/calendar-response', () => ({ sendCalendar }))

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getRouterParam', getRouterParam)
vi.stubGlobal('getQuery', () => ({ slug: 'from-the-query' }))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://aroundhere.live' } }))

type Handler = (event: unknown) => Promise<unknown>
const get = (await import('../calendar.ics.get')).default as unknown as Handler
const head = (await import('../calendar.ics.head')).default as unknown as Handler

beforeEach(() => {
  vi.clearAllMocks()
  getRouterParam.mockImplementation((_event: unknown, name: string) => name === 'slug' ? 'iron-horse' : undefined)
  sendCalendar.mockReturnValue('sent')
})

describe('the venue calendar address', () => {
  it('builds the feed for the venue in the address and sends it as one anyone may store', async () => {
    const feed = { ics: 'x', filename: 'iron-horse.ics' }
    venueFeed.mockResolvedValue(feed)
    const event = {}

    expect(await get(event)).toBe('sent')
    expect(venueFeed).toHaveBeenCalledWith(prisma, 'iron-horse', { siteUrl: 'https://aroundhere.live', now: expect.any(Date) })
    expect(sendCalendar).toHaveBeenCalledWith(event, feed, 'public')
  })

  it('passes on a venue that was not found', async () => {
    venueFeed.mockResolvedValue(null)

    await get({})

    expect(sendCalendar).toHaveBeenCalledWith({}, null, 'public')
  })

  it('answers a HEAD request the same way', () => {
    expect(head).toBe(get)
  })
})
