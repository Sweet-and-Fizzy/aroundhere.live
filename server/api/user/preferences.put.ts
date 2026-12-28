import prisma from '../../utils/prisma'
import { buildUserTasteProfile } from '../../services/artist-profile'
import { regionAccess } from '../../utils/region-visibility'
import { HOLDING_REGION_SLUG } from '../../utils/geo'
import { usableArea } from '../../utils/account-area'
import type { Prisma } from '@prisma/client'

// More areas than there could be to choose from
const MOST_AREAS = 100

/** Which areas to include as well (true) and which to drop (false), by id; null when it is not that. */
function readExtraAreas(sent: unknown): { on: string[]; off: string[] } | null {
  if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return null
  const entries = Object.entries(sent)
  if (entries.length > MOST_AREAS || entries.some(([, on]) => typeof on !== 'boolean')) return null
  return { on: entries.filter(([, on]) => on).map(([id]) => id), off: entries.filter(([, on]) => !on).map(([id]) => id) }
}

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
    extraAreas?: Prisma.UserExtraAreaUpdateManyWithoutUserNestedInput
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

  // Each area is sent as its own change, so a page left open cannot put back
  // one that was dropped elsewhere since
  const extra = body.extraAreas === undefined ? { on: [], off: [] } : readExtraAreas(body.extraAreas)
  if (!extra) {
    throw createError({ statusCode: 400, message: 'Unknown area' })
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

  if (extra.on.length > 0) {
    // Without a usable area of its own the account gets nothing from any other
    const own = updateData.regionId ?? current?.regionId
    if (!own || !hasUsableArea) {
      throw createError({ statusCode: 400, message: 'Choose your area first' })
    }
    if (extra.on.includes(own)) {
      throw createError({ statusCode: 400, message: 'That is already your area' })
    }
    // By the same rule as the account's own area
    const access = await regionAccess(event)
    const found = await prisma.region.findMany({
      where: { id: { in: extra.on }, isActive: true, slug: { not: HOLDING_REGION_SLUG }, ...access.region },
      select: { id: true },
    })
    if (found.length !== extra.on.length) {
      throw createError({ statusCode: 400, message: 'Unknown area' })
    }
  }
  // An area that becomes the account's own is no longer an extra one, and one
  // it moves on from is not still followed. Both are dropped, since a save made
  // at the same moment can have stored its own area as an extra
  const moved = updateData.regionId ? [updateData.regionId, current?.regionId].filter((id): id is string => !!id && !extra.on.includes(id)) : []
  const dropped = [...extra.off, ...moved]
  if (dropped.length > 0 || extra.on.length > 0) {
    updateData.extraAreas = {
      ...(dropped.length > 0 && { deleteMany: { regionId: { in: dropped } } }),
      ...(extra.on.length > 0 && { createMany: { data: extra.on.map(regionId => ({ regionId })), skipDuplicates: true } }),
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

  // Build/update taste profile if interest description was updated or cleared
  // This generates both interestEmbedding and tasteProfileEmbedding
  // It takes seconds, so the save does not wait. A caller that needs the result
  // asks for it with POST /api/user/taste-profile, which joins this one.
  if (interestDescriptionChanged) {
    void buildUserTasteProfile(userId)
  }

  return user
})
