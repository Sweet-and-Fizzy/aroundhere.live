import type { Prisma } from '@prisma/client'

export type RegionSummary = { id: string; name: string; timezone: string }

/** Events that belong in the weekly listings, before region and date filters. */
export const listableEventWhere: Prisma.EventWhereInput = {
  // Never list a hidden region, even for an account that points at one
  region: { isPublic: true },
  isCancelled: false,
  reviewStatus: 'APPROVED',
  // Every kind but private events, for anyone; splitByKind narrows it to the
  // kinds a person chose. A null kind has to be named, or "not" would drop it.
  OR: [{ eventType: null }, { eventType: { not: 'PRIVATE' } }],
}
