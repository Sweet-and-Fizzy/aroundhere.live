import prisma from '../../utils/prisma'
import { setCacheHeaders } from '../../utils/cache'
import { regionAccess } from '../../utils/region-visibility'
import { sanitizeHtml } from '../../utils/html'
import { publicEventArtists } from '../../utils/artist-public'

export default defineEventHandler(async (event) => {
  setCacheHeaders(event)

  const id = getRouterParam(event, 'id')

  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event ID is required',
    })
  }

  const access = await regionAccess(event)
  const eventData = await prisma.event.findFirst({
    where: { id, ...access.event },
    include: {
      venue: true,
      region: {
        select: {
          id: true,
          name: true,
          slug: true,
          timezone: true,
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
          artist: true,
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

  return {
    ...eventData,
    // Again, as one saved long ago was cleaned less strictly
    descriptionHtml: eventData.descriptionHtml && sanitizeHtml(eventData.descriptionHtml),
    eventArtists: publicEventArtists(eventData.eventArtists),
  }
})
