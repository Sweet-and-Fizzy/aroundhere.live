/**
 * POST /api/unsubscribe?token=
 * Turns off the kind of mail the link came in: the weekly email, or artist
 * alerts. Needs no session, because mail clients call this directly for
 * one-click unsubscribe (RFC 8058).
 */
import type { Prisma } from '@prisma/client'
import type { UnsubscribeKind } from '../../shared/utils/unsubscribe'
import { prisma } from '../utils/prisma'
import { verifyUnsubscribeToken } from '../utils/unsubscribe-token'

const TURN_OFF: Record<UnsubscribeKind, Prisma.UserUpdateManyMutationInput> = {
  'weekly': { enableRecommendations: false },
  'artist-alerts': { notifyFavoriteArtists: false },
}

export default defineEventHandler(async (event) => {
  const token = getQuery(event).token
  const link = typeof token === 'string'
    ? verifyUnsubscribeToken(token, process.env.NUXT_SESSION_PASSWORD ?? '')
    : null

  if (!link) {
    throw createError({ statusCode: 400, message: 'Invalid unsubscribe link' })
  }

  await prisma.user.updateMany({
    where: { id: link.userId },
    data: TURN_OFF[link.kind],
  })

  return { success: true, kind: link.kind }
})
