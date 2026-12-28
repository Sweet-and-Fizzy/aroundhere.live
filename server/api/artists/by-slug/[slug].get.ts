import prisma from '../../../utils/prisma'
import { setCacheHeaders } from '../../../utils/cache'
import { publicArtist } from '../../../utils/artist-public'
import { regionAccess } from '../../../utils/region-visibility'

export default defineEventHandler(async (event) => {
  setCacheHeaders(event)

  const slug = getRouterParam(event, 'slug')

  if (!slug) {
    throw createError({
      statusCode: 400,
      message: 'Artist slug is required',
    })
  }

  // An artist who only plays hidden regions is not found; one who plays both
  // shows their public dates only
  const access = await regionAccess(event)
  const artist = await prisma.artist.findFirst({
    where: { slug, ...access.artist },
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
        take: 5,
      },
    },
  })

  if (!artist) {
    throw createError({
      statusCode: 404,
      message: 'Artist not found',
    })
  }

  // Get upcoming events for this artist
  const upcomingEvents = await prisma.event.findMany({
    where: {
      eventArtists: {
        some: {
          artistId: artist.id,
        },
      },
      startsAt: { gte: new Date() },
      reviewStatus: 'APPROVED',
      ...access.event,
    },
    include: {
      venue: {
        select: {
          id: true,
          name: true,
          slug: true,
          city: true,
          state: true,
          // The page lists the visitor's area's shows first and the rest apart
          region: { select: { id: true, slug: true, name: true, timezone: true } },
        },
      },
      eventArtists: {
        include: {
          artist: {
            select: {
              id: true,
              name: true,
              slug: true,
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

  // Get past events count
  const pastEventsCount = await prisma.event.count({
    where: {
      eventArtists: {
        some: {
          artistId: artist.id,
        },
      },
      startsAt: { lt: new Date() },
      reviewStatus: 'APPROVED',
      ...access.event,
    },
  })

  // Comedians, authors and others are only linked to non-music events
  const nonMusicEvent = await prisma.event.findFirst({
    where: { eventArtists: { some: { artistId: artist.id } }, isMusic: false },
    select: { id: true },
  })
  const musicEvent = nonMusicEvent && await prisma.event.findFirst({
    where: { eventArtists: { some: { artistId: artist.id } }, isMusic: true },
    select: { id: true },
  })

  return {
    artist: publicArtist(artist),
    upcomingEvents,
    pastEventsCount,
    playsMusic: !nonMusicEvent || !!musicEvent,
  }
})
