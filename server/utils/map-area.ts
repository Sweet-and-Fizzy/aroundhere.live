import type { PrismaClient } from '@prisma/client'
import { createError } from 'h3'
import { readMapArea, inMapArea, type MapAreaFilter } from '../../shared/utils/mapArea'
import type { RegionAccess } from './region-visibility'

/**
 * The map area a request names (`mapBounds` or `mapNear`), if it names one.
 * A value that is there and malformed is refused: it must never be read as
 * "no map area", which would list everything.
 */
export function mapAreaOf(query: Record<string, unknown>): MapAreaFilter | undefined {
  const { area, invalid } = readMapArea(query)
  if (invalid) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid map area', message: 'Invalid map area' })
  }
  return area ?? undefined
}

/**
 * The venues inside a map area, among those this visitor may see: the same
 * venues the map itself is given (active ones), decided by the same rule as
 * the page uses for its count. A venue with no coordinates is in no map area.
 */
export async function mapAreaVenues(
  prisma: PrismaClient,
  area: MapAreaFilter,
  access: RegionAccess,
): Promise<Array<{ id: string; regionId: string | null }>> {
  const venues = await prisma.venue.findMany({
    where: { isActive: true, latitude: { not: null }, longitude: { not: null }, ...access.venue },
    select: { id: true, regionId: true, latitude: true, longitude: true },
  })
  return venues.filter(venue => inMapArea(venue, area)).map(venue => ({ id: venue.id, regionId: venue.regionId }))
}
