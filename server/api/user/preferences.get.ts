import prisma from '../../utils/prisma'
import { HOLDING_REGION_SLUG } from '../../utils/geo'
import { regionAccess } from '../../utils/region-visibility'
import { areasOf } from '../../utils/account-area'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)

  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Authentication required',
    })
  }

  const userId = session.user.id as string

  // Check if user has a taste profile embedding (not accessible via Prisma due to vector type)
  const profileCheck = await prisma.$queryRaw<Array<{ has_profile: boolean }>>`
    SELECT "tasteProfileEmbedding" IS NOT NULL as has_profile
    FROM users WHERE id = ${userId}
  `
  const hasTasteProfile = profileCheck[0]?.has_profile ?? false

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      // Profile
      email: true,
      displayName: true,
      regionId: true,
      region: {
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
          isPublic: true,
        },
      },
      extraAreas: {
        select: { region: { select: { id: true, name: true, slug: true, isActive: true, isPublic: true } } },
        orderBy: { region: { name: 'asc' } },
      },
      // Notification preferences
      emailNotifications: true,
      notificationFrequency: true,
      notifyFavoriteArtists: true,
      // Recommendation preferences
      enableRecommendations: true,
      // Whether the Wednesday email can reach this address
      emailVerified: true,
      lastRecommendationSent: true,
      interestDescription: true,
    },
  })

  if (!user) {
    throw createError({
      statusCode: 404,
      message: 'User not found',
    })
  }

  // Also fetch available regions for the dropdown
  const access = await regionAccess(event)
  const regions = await prisma.region.findMany({
    where: { isActive: true, slug: { not: HOLDING_REGION_SLUG }, ...access.region },
    select: {
      id: true,
      name: true,
      slug: true,
    },
    orderBy: { name: 'asc' },
  })

  const { lastRecommendationSent, extraAreas, ...shown } = user
  const followed = areasOf(user)
  return {
    ...shown,
    // Areas chosen to include besides its own
    extraAreaIds: extraAreas.map(extra => extra.region.id),
    // The first Wednesday email needs a confirmed address (weeklyRecipientWhere)
    weeklyEmailReaches: user.emailVerified || lastRecommendationSent != null,
    hasTasteProfile,
    // The areas its picks and emails do cover, its own first
    followedAreas: followed.map(({ id, name, slug }) => ({ id, name, slug })),
    // Whether email goes to this account's area; a hidden, retired or holding area gets none
    areaGetsMail: followed.length > 0,
    availableRegions: regions,
  }
})
