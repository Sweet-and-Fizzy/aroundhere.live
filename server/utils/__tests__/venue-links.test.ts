import { describe, it, expect, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { groupVenueLinks, publicVenueLinks } from '../venue-links'

const valley = { name: 'the Pioneer Valley', slug: 'pioneer-valley' }
const berkshires = { name: 'the Berkshires', slug: 'in-the-berkshires' }
const holding = { name: 'Other', slug: 'other' }

describe('the venue links for readers without scripts', () => {
  it('are grouped by area name, areas and venues in name order', () => {
    const groups = groupVenueLinks([
      { name: 'Stone Church', slug: 'stone-church', region: valley },
      { name: 'Barrington Hall', slug: 'barrington-hall', region: berkshires },
      { name: 'Iron Horse', slug: 'iron-horse', region: valley },
    ])
    expect(groups).toEqual([
      { area: 'Berkshires', venues: [{ name: 'Barrington Hall', slug: 'barrington-hall' }] },
      { area: 'Pioneer Valley', venues: [{ name: 'Iron Horse', slug: 'iron-horse' }, { name: 'Stone Church', slug: 'stone-church' }] },
    ])
  })

  it('never use the holding area as a heading: its venues, and ones with no area, come last under none', () => {
    const groups = groupVenueLinks([
      { name: 'Waiting Room', slug: 'waiting-room', region: holding },
      { name: 'Iron Horse', slug: 'iron-horse', region: valley },
      { name: 'Nowhere Hall', slug: 'nowhere-hall', region: null },
    ])
    expect(groups.map(g => g.area)).toEqual(['Pioneer Valley', null])
    expect(groups[1]!.venues.map(v => v.slug)).toEqual(['nowhere-hall', 'waiting-room'])
  })

  it('are no groups when there are no venues', () => {
    expect(groupVenueLinks([])).toEqual([])
  })

  it('are read with the signed-out rules whoever is asking: active venues in public areas only', async () => {
    const findMany = vi.fn(async () => [{ name: 'Iron Horse', slug: 'iron-horse', region: valley }])
    const groups = await publicVenueLinks({ venue: { findMany } } as unknown as PrismaClient)
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isActive: true, region: { isPublic: true } },
    }))
    expect(groups).toEqual([{ area: 'Pioneer Valley', venues: [{ name: 'Iron Horse', slug: 'iron-horse' }] }])
  })
})
