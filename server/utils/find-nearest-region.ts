import type { PrismaClient } from '@prisma/client'
import { HOLDING_REGION_SLUG, nearestRegion } from './geo'

/**
 * Nearest active, non-holding region by centroid. Null if none have centroids.
 * A visitor is only ever matched to a public region. Placing an event or venue
 * passes includeHidden, so something inside a hidden city goes to that city
 * and not to the nearest public region.
 */
export async function findNearestRegion(prisma: PrismaClient, lat: number, lng: number, opts: { includeHidden?: boolean } = {}) {
  const regions = await prisma.region.findMany({
    where: {
      isActive: true,
      ...(!opts.includeHidden && { isPublic: true }),
      slug: { not: HOLDING_REGION_SLUG },
      centroidLat: { not: null },
      centroidLng: { not: null },
    },
    select: { id: true, name: true, slug: true, timezone: true, centroidLat: true, centroidLng: true },
  })
  const points = regions.map(r => ({ ...r, centroidLat: r.centroidLat!, centroidLng: r.centroidLng! }))
  return nearestRegion(points, lat, lng)
}
