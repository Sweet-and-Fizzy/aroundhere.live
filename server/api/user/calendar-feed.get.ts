import prisma from '../../utils/prisma'
import { feedKeyFor, personalFeedPath } from '../../utils/calendar-feed'

/**
 * The address of the signed-in account's calendar feed. The first request
 * makes it.
 * GET /api/user/calendar-feed
 */
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)

  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Authentication required',
    })
  }

  setHeader(event, 'Cache-Control', 'private, no-store')

  const key = await feedKeyFor(prisma, session.user.id as string)
  if (!key) {
    throw createError({
      statusCode: 404,
      message: 'Account not found',
    })
  }

  return { path: personalFeedPath(key) }
})
