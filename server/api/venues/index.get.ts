import type { Prisma } from '@prisma/client'
import prisma from '../../utils/prisma'
import { venueListPaging, venueListPagination } from '../../utils/venue-list-paging'
import { regionAccess } from '../../utils/region-visibility'
import { upcomingListedEvents } from '../../utils/event-query'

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

  // Events as the home list shows them by default, the same ones the venue
  // page lists, so a venue's count matches what its page shows
  const listedEvents = upcomingListedEvents(access.seesHidden)

  const [venues, total] = await Promise.all([
    prisma.venue.findMany({
      where,
      include: {
        region: {
          select: {
            id: true,
            name: true,
            slug: true,
            timezone: true,
          },
        },
        _count: {
          select: {
            events: { where: listedEvents },
          },
        },
        events: {
          where: listedEvents,
          orderBy: { startsAt: 'asc' },
          take: 1,
          select: { title: true, startsAt: true },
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
