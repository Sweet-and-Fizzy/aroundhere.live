import prisma from '../../utils/prisma'
import { personalFeedPath, replaceFeedKey } from '../../utils/calendar-feed'

/**
 * Give the signed-in account a new calendar address. The old one stops working.
 * POST /api/user/calendar-feed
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

  const key = await replaceFeedKey(prisma, session.user.id as string)
  if (!key) {
    throw createError({
      statusCode: 404,
      message: 'Account not found',
    })
  }

  return { path: personalFeedPath(key) }
})
