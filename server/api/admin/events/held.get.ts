import prisma from '../../../utils/prisma'
import { heldReason } from '../../../utils/held-events'

/** The page lists this many and says so when there are more. */
const HELD_LIST_LIMIT = 200

/**
 * Upcoming scraped listings that are held for review and so hidden from the
 * public. Submitted events are reviewed on the submissions page instead.
 */
export default defineEventHandler(async (event) => {
  // Check authentication
  const session = await getUserSession(event)
  if (!session?.user || !['ADMIN', 'MODERATOR'].includes(session.user.role)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Unauthorized - Admin or Moderator access required',
    })
  }

  const where = {
    reviewStatus: 'FLAGGED' as const,
    submittedById: null,
    isCancelled: false,
    startsAt: { gte: new Date() },
  }
  const [held, total] = await Promise.all([prisma.event.findMany({
    where,
    select: {
      id: true,
      title: true,
      slug: true,
      startsAt: true,
      classificationAttempts: true,
      classificationConfidence: true,
      venue: { select: { name: true, slug: true } },
    },
    orderBy: { startsAt: 'asc' },
    take: HELD_LIST_LIMIT,
  }), prisma.event.count({ where })])

  return {
    total,
    limit: HELD_LIST_LIMIT,
    events: held.map(({ classificationAttempts, classificationConfidence, ...e }) => ({
      ...e,
      reason: heldReason({ classificationAttempts, classificationConfidence }),
    })),
  }
})
