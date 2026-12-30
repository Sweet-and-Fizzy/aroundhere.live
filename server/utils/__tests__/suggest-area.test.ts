import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import type { PrismaClient } from '@prisma/client'
import { areaNearVisitor } from '../suggest-area'
import { findNearestRegion } from '../find-nearest-region'

vi.mock('../find-nearest-region', () => ({ findNearestRegion: vi.fn() }))
const nearest = vi.mocked(findNearestRegion)
type Nearest = Awaited<ReturnType<typeof findNearestRegion>>

const prisma = {} as PrismaClient
const pv = { id: 'r2', name: 'the Pioneer Valley', slug: 'pioneer-valley', timezone: 'America/New_York', centroidLat: 42.3, centroidLng: -72.6 }

function visit(headers: Record<string, string>) {
  const req = new IncomingMessage(new Socket())
  Object.assign(req.headers, headers)
  return createEvent(req, new ServerResponse(req))
}
const at = (lat: string, lng: string) => visit({ 'cf-iplatitude': lat, 'cf-iplongitude': lng })

describe('areaNearVisitor', () => {
  beforeEach(() => {
    nearest.mockReset()
    nearest.mockResolvedValue({ region: pv, distance: 40 } as Nearest)
  })

  it('is the nearest public area within 100 miles of where Cloudflare says the visitor is', async () => {
    expect(await areaNearVisitor(prisma, at('42.30000', '-72.60000')))
      .toEqual({ located: true, region: { id: 'r2', name: 'the Pioneer Valley', slug: 'pioneer-valley' } })
    // Only public regions are ever offered
    expect(nearest.mock.lastCall).toEqual([prisma, 42.3, -72.6])
  })

  it('is no area for someone further away, who is still known to be somewhere', async () => {
    nearest.mockResolvedValue({ region: pv, distance: 100.1 } as Nearest)
    expect(await areaNearVisitor(prisma, at('34.05', '-118.24'))).toEqual({ located: true, region: null })
  })

  it.each([
    ['no headers', {}],
    ['one header', { 'cf-iplatitude': '42.3' }],
    ['empty headers', { 'cf-iplatitude': '', 'cf-iplongitude': '' }],
    ['words', { 'cf-iplatitude': 'north', 'cf-iplongitude': 'west' }],
    ['a point off the globe', { 'cf-iplatitude': '142.3', 'cf-iplongitude': '-72.6' }],
    ['0, 0, which stands for unknown', { 'cf-iplatitude': '0.00000', 'cf-iplongitude': '0.00000' }],
  ])('does not know where someone is from %s', async (_name, headers) => {
    expect(await areaNearVisitor(prisma, visit(headers as Record<string, string>))).toEqual({ located: false, region: null })
    expect(nearest).not.toHaveBeenCalled()
  })

  describe('on an event page', () => {
    const boston = { id: 'b', name: 'Boston', slug: 'boston', centroidLat: 42.35, centroidLng: -71.1 }
    const findFirst = vi.fn()
    const db = { event: { findFirst } } as unknown as PrismaClient
    const inArea = (region: unknown) => findFirst.mockResolvedValue({ region })
    const fromBoston = () => at('42.36', '-71.06')
    beforeEach(() => {
      findFirst.mockReset()
      nearest.mockResolvedValue({ region: boston, distance: 2 } as unknown as Nearest)
    })

    it.each([
      ['the Pioneer Valley', pv],
      ['the Berkshires', { id: 'bk', name: 'the Berkshires', slug: 'berkshires', centroidLat: 42.4, centroidLng: -73.25 }],
    ])('is the event\'s area for a connection that looks like Boston and an event in %s', async (_name, region) => {
      inArea(region)
      expect(await areaNearVisitor(db, fromBoston(), 'a-show')).toEqual({ located: true, region: { id: region.id, name: region.name, slug: region.slug } })
    })

    it('is still the area near them for an event much further away', async () => {
      nearest.mockResolvedValue({ region: pv, distance: 2 } as Nearest)
      inArea({ id: 'bk', name: 'Brooklyn', slug: 'brooklyn', centroidLat: 40.706, centroidLng: -73.954 })
      expect((await areaNearVisitor(db, at('42.325', '-72.641'), 'a-show')).region?.slug).toBe('pioneer-valley')
    })

    it('is the event\'s area when nothing says where they are', async () => {
      inArea(pv)
      expect(await areaNearVisitor(db, visit({}), 'a-show')).toEqual({ located: false, region: { id: 'r2', name: 'the Pioneer Valley', slug: 'pioneer-valley' } })
    })

    it('is the area near them when the event is not found, looking only at what the public may see', async () => {
      findFirst.mockResolvedValue(null)
      expect((await areaNearVisitor(db, fromBoston(), 'a-show')).region?.slug).toBe('boston')
      expect(findFirst.mock.lastCall![0].where).toEqual({
        slug: 'a-show', reviewStatus: 'APPROVED', region: { isActive: true, isPublic: true, slug: { not: 'other' } },
      })
    })
  })

  it('never throws', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    nearest.mockRejectedValue(new Error('down'))
    expect(await areaNearVisitor(prisma, at('42.3', '-72.6'))).toEqual({ located: false, region: null })
  })
})
