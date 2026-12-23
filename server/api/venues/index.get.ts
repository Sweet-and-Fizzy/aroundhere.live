import type { Prisma } from '@prisma/client'
import prisma from '../../utils/prisma'
import { venueListPaging, venueListPagination } from '../../utils/venue-list-paging'
import { regionAccess } from '../../utils/region-visibility'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)

  const regionId = query.regionId as string | undefined
  const venueType = query.venueType as string | undefined
  const paging = venueListPaging(query)

  const access = await regionAccess(event)
  const where: Prisma.VenueWhereInput = {
    isActive: true,
    ...access.venue,
    ...(regionId && { regionId }),
    ...(venueType && { venueType: venueType as Prisma.EnumVenueTypeFilter }),
  }

  const [venues, total] = await Promise.all([
    prisma.venue.findMany({
      where,
      include: {
        region: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        _count: {
          select: {
            events: {
              where: {
                startsAt: { gte: new Date() },
                // Don't filter by reviewStatus - show all future events
              },
            },
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
      take: paging.take,
      skip: paging.skip,
    }),
    prisma.venue.count({ where }),
  ])

  return {
    venues,
    pagination: venueListPagination(paging, total),
  }
})
