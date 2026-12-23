import prisma from '../../../utils/prisma'
import { buildUserTasteProfile } from '../../../services/artist-profile'
import { regionAccess } from '../../../utils/region-visibility'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)

  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Authentication required',
    })
  }

  const userId = session.user.id as string
  const body = await readBody(event)

  if (!body.artistId) {
    throw createError({
      statusCode: 400,
      message: 'artistId is required',
    })
  }

  // Verify artist exists
  const access = await regionAccess(event)
  const artist = await prisma.artist.findFirst({
    where: { id: body.artistId, ...access.artist },
    select: { id: true, name: true, slug: true },
  })

  if (!artist) {
    throw createError({
      statusCode: 404,
      message: 'Artist not found',
    })
  }

  // Create favorite (upsert to handle duplicates gracefully)
  const favorite = await prisma.userFavoriteArtist.upsert({
    where: {
      userId_artistId: {
        userId,
        artistId: body.artistId,
      },
    },
    update: {},
    create: {
      userId,
      artistId: body.artistId,
    },
    include: {
      artist: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  })

  // Rebuild taste profile in background (don't await)
  buildUserTasteProfile(userId).catch(err => {
    console.error('Failed to rebuild taste profile after adding artist:', err)
  })

  return { success: true, artist: favorite.artist }
})
