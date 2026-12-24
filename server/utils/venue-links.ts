import type { PrismaClient } from '@prisma/client'
import { HOLDING_REGION_SLUG } from './geo'
import { PUBLIC_ONLY } from './region-visibility'

interface VenueLinkRow {
  name: string
  slug: string
  region: { name: string, slug: string } | null
}

export interface VenueLinkGroup {
  /** The area's name without a leading "the"; null for venues with no area to name. */
  area: string | null
  venues: Array<{ name: string, slug: string }>
}

/**
 * Venue links grouped by area, areas and venues in name order. The holding
 * area is never a heading: its venues, and any with no area, come last under none.
 */
export function groupVenueLinks(rows: VenueLinkRow[]): VenueLinkGroup[] {
  const byArea = new Map<string | null, VenueLinkGroup>()
  for (const row of rows) {
    const area = row.region && row.region.slug !== HOLDING_REGION_SLUG ? row.region.name.replace(/^the\s+/i, '') : null
    if (!byArea.has(area)) byArea.set(area, { area, venues: [] })
    byArea.get(area)!.venues.push({ name: row.name, slug: row.slug })
  }
  const groups = [...byArea.values()]
  for (const group of groups) group.venues.sort((a, b) => a.name.localeCompare(b.name))
  return groups.sort((a, b) => {
    if (a.area === null) return 1
    if (b.area === null) return -1
    return a.area.localeCompare(b.area)
  })
}

/**
 * A link to every venue page a signed-out visitor can open, for the list the
 * venues page writes for readers without scripts. Always the signed-out rules,
 * whoever is asking, since that list is the same for everyone.
 */
export async function publicVenueLinks(prisma: PrismaClient): Promise<VenueLinkGroup[]> {
  const rows = await prisma.venue.findMany({
    where: { isActive: true, ...PUBLIC_ONLY.venue },
    select: { name: true, slug: true, region: { select: { name: true, slug: true } } },
  })
  return groupVenueLinks(rows)
}
