import prisma from '../../utils/prisma'
import { setCacheHeaders } from '../../utils/cache'
import { regionAccess } from '../../utils/region-visibility'
import { venueHasFeed } from '../../utils/calendar-feed'

export default defineEventHandler(async (event) => {
  setCacheHeaders(event)

  const slug = getRouterParam(event, 'slug')

  if (!slug) {
    throw createError({
      statusCode: 400,
      message: 'Venue slug is required',
    })
  }

  const access = await regionAccess(event)
  const venue = await prisma.venue.findFirst({
    where: { slug, ...access.venue },
    include: {
      region: {
        select: {
          id: true,
          name: true,
          slug: true,
          isPublic: true,
        },
      },
    },
  })

  if (!venue) {
    throw createError({
      statusCode: 404,
      message: 'Venue not found',
    })
  }

  // Get upcoming events for this venue
  const events = await prisma.event.findMany({
    where: {
      venueId: venue.id,
      startsAt: { gte: new Date() },
      reviewStatus: 'APPROVED',
      isCancelled: false,
    },
    include: {
      eventArtists: {
        include: {
          artist: {
            select: {
              id: true,
              name: true,
              slug: true,
              genres: true,
            },
          },
        },
        orderBy: {
          order: 'asc',
        },
      },
    },
    orderBy: {
      startsAt: 'asc',
    },
    take: 50,
  })

  // The area's own flags stay out of the answer; only the yes or no below goes
  const { id, name, slug: regionSlug } = venue.region
  const region = { id, name, slug: regionSlug }

  return {
    venue: { ...venue, region },
    events,
    // Whether /venues/<slug>/calendar.ics exists for this venue
    calendarFeed: venueHasFeed(venue),
  }
})
