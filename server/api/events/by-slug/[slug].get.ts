import prisma from '../../../utils/prisma'
import { regionAccess } from '../../../utils/region-visibility'
import { isPublicListing } from '../../../utils/event-query'
import { sanitizeHtml } from '../../../utils/html'
import { publicEventArtists } from '../../../utils/artist-public'

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  const session = await getUserSession(event)
  const userId = session?.user?.id as string | undefined

  if (!slug) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event slug is required',
    })
  }

  // An event in a hidden region is not found, except by the person who added it
  const access = await regionAccess(event)
  const eventData = await prisma.event.findFirst({
    where: {
      slug,
      ...(!access.seesHidden && {
        OR: [access.event, ...(userId ? [{ submittedById: userId }] : [])],
      }),
    },
    include: {
      venue: {
        include: {
          region: {
            select: {
              timezone: true,
            },
          },
        },
      },
      region: {
        select: {
          id: true,
          name: true,
          slug: true,
          timezone: true,
          isPublic: true,
        },
      },
      source: {
        select: {
          id: true,
          name: true,
          type: true,
        },
      },
      eventArtists: {
        include: {
          artist: {
            include: {
              artistReviews: {
                include: {
                  review: {
                    include: {
                      source: {
                        select: {
                          name: true,
                          slug: true,
                        },
                      },
                    },
                  },
                },
                orderBy: {
                  review: {
                    publishedAt: 'desc',
                  },
                },
                take: 3, // Limit reviews per artist
              },
            },
          },
        },
        orderBy: {
          order: 'asc',
        },
      },
    },
  })

  if (!eventData) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Event not found',
    })
  }

  // Access control: only show non-APPROVED events to their submitter, admins, or venue moderators
  const isAdmin = session?.user?.role === 'ADMIN' || session?.user?.role === 'MODERATOR'
  const isSubmitter = userId && eventData.submittedById === userId
  let isVenueMod = false
  if (!isAdmin && !isSubmitter && userId && eventData.venueId) {
    const { isVenueModerator } = await import('../../../utils/venue-moderator')
    isVenueMod = await isVenueModerator(prisma, userId, eventData.venueId)
  }
  if (eventData.reviewStatus !== 'APPROVED' && !isAdmin && !isSubmitter && !isVenueMod) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Event not found',
    })
  }

  // Get attendance counts and user's status in parallel
  const [interestedCount, goingCount, userAttendance] = await Promise.all([
    prisma.userEventAttendance.count({
      where: { eventId: eventData.id, status: 'INTERESTED' },
    }),
    prisma.userEventAttendance.count({
      where: { eventId: eventData.id, status: 'GOING' },
    }),
    userId
      ? prisma.userEventAttendance.findUnique({
          where: { userId_eventId: { userId, eventId: eventData.id } },
          select: { status: true },
        })
      : null,
  ])

  // The area's own flags stay out of the answer; only the yes or no below goes
  const { id, name, slug: regionSlug, timezone } = eventData.region
  const region = { id, name, slug: regionSlug, timezone }

  return {
    ...eventData,
    // Again, as one saved long ago was cleaned less strictly
    descriptionHtml: eventData.descriptionHtml && sanitizeHtml(eventData.descriptionHtml),
    region,
    eventArtists: publicEventArtists(eventData.eventArtists),
    interestedCount,
    goingCount,
    userAttendanceStatus: userAttendance?.status ?? null,
    // Whether the calendar file download will serve this event
    calendarFile: isPublicListing(eventData),
  }
})
