import prisma from '../../utils/prisma'
import { setCacheHeaders } from '../../utils/cache'
import { regionAccess } from '../../utils/region-visibility'
import { upcomingListedEvents } from '../../utils/event-query'
import { venueHasFeed } from '../../utils/calendar-feed'

// The rest are a link away, on the home page filtered to the venue
const VENUE_PAGE_EVENTS = 50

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

  // The events the venues list counts for this venue, so the two agree
  const listed = { ...upcomingListedEvents(access.seesHidden), venueId: venue.id }
  const [events, eventCount] = await Promise.all([prisma.event.findMany({
    where: listed,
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
    take: VENUE_PAGE_EVENTS,
  }), prisma.event.count({ where: listed })])

  // The area's own flags stay out of the answer; only the yes or no below goes
  const { id, name, slug: regionSlug } = venue.region
  const region = { id, name, slug: regionSlug }

  return {
    venue: { ...venue, region },
    events,
    // All of them, when there are more than the page lists
    eventCount,
    // Whether /venues/<slug>/calendar.ics exists for this venue
    calendarFeed: venueHasFeed(venue),
  }
})
