import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { H3Event } from 'h3'
import type { PrismaClient } from '@prisma/client'
import { getRequestIP } from 'h3'
import { clearSuggestionCache, suggestAreaFromRequest } from '../suggest-area'
import { findNearestRegion } from '../find-nearest-region'
import { getLocationFromIp } from '../../services/ip-geolocation'

vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  getRequestIP: vi.fn(() => '8.8.8.8'),
}))
vi.mock('../find-nearest-region', () => ({ findNearestRegion: vi.fn() }))
vi.mock('../../services/ip-geolocation', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/ip-geolocation')>()
  return { ...actual, getLocationFromIp: vi.fn() }
})

type Nearest = Awaited<ReturnType<typeof findNearestRegion>>

const requestIp = vi.mocked(getRequestIP)
const nearest = vi.mocked(findNearestRegion)
const locate = vi.mocked(getLocationFromIp)
const update = vi.fn()
const prisma = { user: { update } } as unknown as PrismaClient
const event = {} as H3Event
const pv = { id: 'r2', name: 'Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', centroidLat: 42.3, centroidLng: -72.6 }

beforeEach(() => {
  vi.clearAllMocks()
  clearSuggestionCache()
  requestIp.mockReturnValue('8.8.8.8')
  locate.mockResolvedValue({ lat: 42.3, lng: -72.6 })
})

describe('suggestAreaFromRequest', () => {
  it('suggests the nearest public area within 100 miles', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
    expect(await suggestAreaFromRequest(prisma, event)).toEqual({ id: 'r2', name: 'Pioneer Valley', slug: 'pioneer-valley' })
    // Only public regions are ever offered
    expect(nearest.mock.lastCall).toEqual([prisma, 42.3, -72.6])
  })

  it('never saves the suggestion', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
    await suggestAreaFromRequest(prisma, event)
    expect(update).not.toHaveBeenCalled()
  })

  it('suggests nothing when the nearest area is over 100 miles away', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 150 } as Nearest)
    expect(await suggestAreaFromRequest(prisma, event)).toBeNull()
  })

  it('suggests nothing when the visitor cannot be located', async () => {
    locate.mockResolvedValue(null)
    expect(await suggestAreaFromRequest(prisma, event)).toBeNull()
    expect(nearest).not.toHaveBeenCalled()
  })

  it('suggests nothing instead of throwing when the lookup fails', async () => {
    locate.mockRejectedValue(new Error('boom'))
    await expect(suggestAreaFromRequest(prisma, event)).resolves.toBeNull()
  })

  it('looks an address up once, however often it asks', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
    await suggestAreaFromRequest(prisma, event)
    expect(await suggestAreaFromRequest(prisma, event)).toMatchObject({ id: 'r2' })
    expect(locate).toHaveBeenCalledOnce()
  })

  it('remembers an address that could not be located, too', async () => {
    locate.mockResolvedValue(null)
    await suggestAreaFromRequest(prisma, event)
    await suggestAreaFromRequest(prisma, event)
    expect(locate).toHaveBeenCalledOnce()
  })

  it('looks a different address up separately', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
    await suggestAreaFromRequest(prisma, event)
    requestIp.mockReturnValue('2001:db8::1')
    await suggestAreaFromRequest(prisma, event)
    expect(locate.mock.calls.map(call => call[0])).toEqual(['8.8.8.8', '2001:db8::1'])
  })

  it.each(['8.8.8.8/../admin', 'example.com', '8.8.8.8?fields=1', ''])('never looks up "%s", which is not an address', async (value) => {
    requestIp.mockReturnValue(value)
    expect(await suggestAreaFromRequest(prisma, event)).toBeNull()
    expect(locate).not.toHaveBeenCalled()
  })

  it('stops looking addresses up for an account that asks too often, and suggests nothing', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
    const who = { userId: `busy-${Date.now()}` }
    const results = []
    for (let i = 0; i < 40; i++) {
      requestIp.mockReturnValue(`198.51.100.${i}`)
      results.push(await suggestAreaFromRequest(prisma, event, who))
    }
    expect(results[0]).not.toBeNull()
    expect(results.at(-1)).toBeNull()
    expect(locate.mock.calls.length).toBeLessThan(40)
    expect(locate.mock.calls.length).toBe(30)
  })

  it('does not count an address it already knows against the limit', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
    const who = { userId: `returning-${Date.now()}` }
    requestIp.mockReturnValue('192.0.2.77')
    for (let i = 0; i < 80; i++) await suggestAreaFromRequest(prisma, event, who)
    expect(locate).toHaveBeenCalledOnce()
    expect(await suggestAreaFromRequest(prisma, event, who)).not.toBeNull()
  })

  it('does not remember "nothing" for an address it was too busy to look up', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
    const who = { userId: `burst-${Date.now()}` }
    for (let i = 0; i < 30; i++) {
      requestIp.mockReturnValue(`198.51.101.${i}`)
      await suggestAreaFromRequest(prisma, event, who)
    }
    requestIp.mockReturnValue('198.51.101.200')
    expect(await suggestAreaFromRequest(prisma, event, who)).toBeNull()
    // Someone else at that address is still looked up
    expect(await suggestAreaFromRequest(prisma, event, { userId: `other-${Date.now()}` })).not.toBeNull()
  })
})
