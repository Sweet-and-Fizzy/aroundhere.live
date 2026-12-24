import prisma from '../../utils/prisma'
import { buildUserTasteProfile } from '../../services/artist-profile'
import { regionAccess } from '../../utils/region-visibility'
import { HOLDING_REGION_SLUG } from '../../utils/geo'
import { usableArea } from '../../utils/account-area'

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

  // Validate notification frequency
  const validFrequencies = ['daily', 'weekly', 'none']
  if (body.notificationFrequency && !validFrequencies.includes(body.notificationFrequency)) {
    throw createError({
      statusCode: 400,
      message: 'Invalid notification frequency. Must be: daily, weekly, or none',
    })
  }

  // Validate interest description length
  if (body.interestDescription && body.interestDescription.length > 500) {
    throw createError({
      statusCode: 400,
      message: 'Interest description must be 500 characters or less',
    })
  }

  const updateData: {
    displayName?: string | null
    regionId?: string
    areaPromptSentAt?: null
    emailNotifications?: boolean
    notificationFrequency?: string
    notifyFavoriteArtists?: boolean
    enableRecommendations?: boolean
    interestDescription?: string | null
  } = {}

  // Nullable string fields: convert empty strings to null
  if (body.displayName !== undefined) {
    updateData.displayName = body.displayName?.trim() || null
  }

  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { regionId: true, region: { select: { slug: true, isActive: true, isPublic: true } } },
  })
  // Whether this save leaves the account with an area email can use
  let hasUsableArea = !!usableArea(current?.region)

  if (body.regionId !== undefined) {
    if (body.regionId !== null && typeof body.regionId !== 'string') {
      throw createError({ statusCode: 400, message: 'Unknown area' })
    }
    // Only a region this person can see may be chosen, and never the holding
    // region. The one already stored is left alone, so other settings still
    // save if it has since been hidden.
    if (!body.regionId) {
      // An area can be changed but not given up: nothing else works without one
      if (current?.regionId) {
        throw createError({ statusCode: 400, message: 'Choose an area' })
      }
    } else if (body.regionId !== current?.regionId) {
      const access = await regionAccess(event)
      const region = await prisma.region.findFirst({
        where: { id: body.regionId, isActive: true, slug: { not: HOLDING_REGION_SLUG }, ...access.region },
        select: { id: true, isPublic: true },
      })
      if (!region) {
        throw createError({ statusCode: 400, message: 'Unknown area' })
      }
      updateData.regionId = region.id
      hasUsableArea = region.isPublic
    }
  }

  // With an area email can use, any request to choose one is over; if the
  // area is ever lost, the account is asked once more
  if (hasUsableArea) updateData.areaPromptSentAt = null

  if (body.interestDescription !== undefined) {
    updateData.interestDescription = body.interestDescription?.trim() || null
  }

  // Enum fields: only update if value is valid (validated above)
  if (body.notificationFrequency !== undefined) {
    updateData.notificationFrequency = body.notificationFrequency || 'none'
  }

  // Boolean fields: only update if explicitly boolean
  if (typeof body.emailNotifications === 'boolean') {
    updateData.emailNotifications = body.emailNotifications
  }

  if (typeof body.notifyFavoriteArtists === 'boolean') {
    updateData.notifyFavoriteArtists = body.notifyFavoriteArtists
  }

  if (typeof body.enableRecommendations === 'boolean') {
    updateData.enableRecommendations = body.enableRecommendations
  }

  // Check if interest description changed
  const interestDescriptionChanged = body.interestDescription !== undefined

  const user = await prisma.user.update({
    where: { id: userId },
    data: updateData,
    select: {
      email: true,
      displayName: true,
      regionId: true,
      region: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      emailNotifications: true,
      notificationFrequency: true,
      notifyFavoriteArtists: true,
      enableRecommendations: true,
      interestDescription: true,
    },
  })

  // Build/update taste profile if interest description was updated
  // This generates both interestEmbedding and tasteProfileEmbedding
  if (interestDescriptionChanged && user.interestDescription) {
    try {
      await buildUserTasteProfile(userId)
    } catch (err) {
      // Log error but don't fail the request
      console.error('Failed to build taste profile:', err)
    }
  }

  return user
})
