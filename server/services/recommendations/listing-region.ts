import type { Prisma } from '@prisma/client'

export type RegionSummary = { id: string; name: string; timezone: string }

/** Events that belong in the weekly listings, before region and date filters. */
export const listableEventWhere: Prisma.EventWhereInput = {
  // Never list a hidden region, even for an account that points at one
  region: { isPublic: true },
  isCancelled: false,
  reviewStatus: 'APPROVED',
  // Only include music events
  OR: [
    { isMusic: true },
    { isMusic: null, eventType: null }, // Unclassified, might be music
  ],
}
