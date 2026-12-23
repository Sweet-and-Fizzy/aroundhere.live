import { describe, it, expect } from 'vitest'
import { planPartitionWrite, findNameCollisions, checkProposal, type PartitionPlanInput } from '../partition-plan'
import { newRegionVisibility } from '../partition-plan'

const t = (townKey: string) => [townKey, { townKey, city: townKey.split('|')[0]!, state: 'MA', lat: 42.5, lng: -70.9 }] as const

function input(over: Partial<PartitionPlanInput> = {}): PartitionPlanInput {
  return {
    proposal: [
      { existingRegionId: null, name: 'the North Shore', townKeys: ['salem|ma', 'beverly|ma'] },
      { existingRegionId: 'pv', name: 'the Pioneer Valley', townKeys: ['easthampton|ma'] },
    ],
    towns: new Map([t('salem|ma'), t('beverly|ma'), t('easthampton|ma')]),
    adminTownKeys: new Set(),
    venues: [
      { id: 'v1', slug: 'the-hangar', regionId: 'holding', townKey: 'salem|ma' },
      { id: 'v2', slug: 'gulu-gulu', regionId: 'holding', townKey: 'salem|ma' },
      { id: 'v3', slug: 'the-hangar', regionId: 'holding', townKey: 'beverly|ma' },
      { id: 'v4', slug: 'cafe', regionId: 'pv', townKey: 'easthampton|ma' },
    ],
    venueSlugsByRegion: new Map([['pv', new Set(['cafe'])], ['holding', new Set(['the-hangar', 'gulu-gulu'])]]),
    takenRegionSlugs: new Set(['pioneer-valley', 'other']),
    ...over,
  }
}

describe('planPartitionWrite', () => {
  it('creates new regions with derived slugs', () => {
    expect(planPartitionWrite(input()).newRegions).toEqual([{ name: 'the North Shore', slug: 'north-shore' }])
  })

  it('upserts every proposed town with its region ref', () => {
    const plan = planPartitionWrite(input())
    expect(plan.townUpserts.map(u => [u.townKey, u.region])).toEqual([
      ['salem|ma', { newIndex: 0 }], ['beverly|ma', { newIndex: 0 }], ['easthampton|ma', { existingId: 'pv' }],
    ])
  })

  it('moves holding-region venues and leaves venues already in place alone', () => {
    const plan = planPartitionWrite(input())
    expect(plan.venueMoves.map(m => m.venueId)).toEqual(['v1', 'v2', 'v3'])
  })

  it('suffixes an incoming venue slug that collides in the target region', () => {
    const plan = planPartitionWrite(input())
    expect(plan.venueMoves.find(m => m.venueId === 'v1')!.newSlug).toBeNull()
    expect(plan.venueMoves.find(m => m.venueId === 'v3')!.newSlug).toBe('the-hangar-2')
  })

  it('suffixes against venues already in an existing target region', () => {
    const plan = planPartitionWrite(input({
      venues: [{ id: 'v9', slug: 'cafe', regionId: 'holding', townKey: 'easthampton|ma' }],
    }))
    expect(plan.venueMoves).toEqual([{ venueId: 'v9', fromRegionId: 'holding', region: { existingId: 'pv' }, newSlug: 'cafe-2' }])
  })

  it('never touches ADMIN towns or their venues', () => {
    const plan = planPartitionWrite(input({ adminTownKeys: new Set(['beverly|ma']) }))
    expect(plan.townUpserts.map(u => u.townKey)).not.toContain('beverly|ma')
    expect(plan.venueMoves.map(m => m.venueId)).not.toContain('v3')
  })
})

describe('planPartitionWrite safety', () => {
  it('does not move venues for a town key absent from towns', () => {
    const plan = planPartitionWrite(input({ towns: new Map([t('salem|ma'), t('easthampton|ma')]) }))
    expect(plan.venueMoves.map(m => m.venueId)).toEqual(['v1', 'v2'])
  })
})

describe('checkProposal', () => {
  const towns = ['salem|ma', 'beverly|ma', 'easthampton|ma'].map(k => t(k)[1])
  const base = { towns, holdingRegionId: 'holding', existingRegionIds: new Set(['pv', 'holding']) }

  it('lowercases and trims keys and treats falsy ids as new', () => {
    const r = checkProposal({ ...base, regions: [{ existingRegionId: '' as unknown as null, name: 'A', townKeys: [' Salem|MA '] }] })
    expect(r).toEqual({ ok: true, regions: [{ existingRegionId: null, name: 'A', townKeys: ['salem|ma'] }] })
  })

  it('merges new entries with the same normalized name', () => {
    const r = checkProposal({ ...base, regions: [
      { existingRegionId: null, name: 'the North Shore', townKeys: ['salem|ma'] },
      { existingRegionId: null, name: 'North Shore', townKeys: ['beverly|ma'] },
    ] })
    expect(r).toEqual({ ok: true, regions: [{ existingRegionId: null, name: 'the North Shore', townKeys: ['salem|ma', 'beverly|ma'] }] })
  })

  it('rejects duplicate keys, unknown towns, holding and unknown region ids', () => {
    const r = checkProposal({ ...base, regions: [
      { existingRegionId: null, name: 'A', townKeys: ['salem|ma', 'nowhere|ma'] },
      { existingRegionId: 'pv', name: 'B', townKeys: ['salem|ma'] },
      { existingRegionId: 'holding', name: 'C', townKeys: [] },
      { existingRegionId: 'zzz', name: 'D', townKeys: [] },
    ] })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors).toHaveLength(4)
  })
})

describe('findNameCollisions', () => {
  it('treats a falsy existingRegionId as new', () => {
    expect(findNameCollisions([{ existingRegionId: '' as unknown as null, name: 'Other', townKeys: [] }], ['other'])).toEqual(['Other'])
  })

  const proposal = [
    { existingRegionId: null, name: 'the North Shore', townKeys: ['salem|ma'] },
    { existingRegionId: null, name: 'Cape Ann', townKeys: ['gloucester|ma'] },
    { existingRegionId: 'pv', name: 'the Pioneer Valley', townKeys: ['easthampton|ma'] },
  ]

  it('flags new regions whose normalized name matches an existing region', () => {
    expect(findNameCollisions(proposal, ['North Shore', 'Other'])).toEqual(['the North Shore'])
  })

  it('ignores entries that reuse an existing region id', () => {
    expect(findNameCollisions(proposal, ['Pioneer Valley'])).toEqual([])
  })

  it('returns nothing when there are no collisions', () => {
    expect(findNameCollisions(proposal, ['Western Massachusetts'])).toEqual([])
  })
})

describe('whether a region made by a split starts public', () => {
  const plan = (moves: Array<[string, number]>) => ({
    newRegions: [{ name: 'North', slug: 'north' }, { name: 'South', slug: 'south' }],
    townUpserts: [],
    venueMoves: moves.map(([fromRegionId, newIndex], i) => ({ venueId: `v${i}`, fromRegionId, region: { newIndex }, newSlug: null })),
  })

  it('keeps venues from a public region public', () => {
    expect(newRegionVisibility(plan([['pub', 0], ['pub', 0]]), new Set(['pub']))).toEqual({ ok: true, isPublic: [true, false] })
  })

  it('keeps venues from a hidden region hidden, and an empty new region hidden', () => {
    expect(newRegionVisibility(plan([['hid', 1]]), new Set(['pub']))).toEqual({ ok: true, isPublic: [false, false] })
  })

  it('refuses a new region that would mix public and hidden venues', () => {
    expect(newRegionVisibility(plan([['pub', 0], ['hid', 0]]), new Set(['pub']))).toEqual({ ok: false, mixed: ['North'] })
  })
})
