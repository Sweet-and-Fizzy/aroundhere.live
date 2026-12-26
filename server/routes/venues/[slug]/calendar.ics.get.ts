import prisma from '../../../utils/prisma'
import { venueFeed } from '../../../utils/calendar-feed'
import { sendCalendar } from '../../../utils/calendar-response'

/**
 * A venue's upcoming events as a calendar to subscribe to.
 * GET /venues/<slug>/calendar.ics
 */
export default defineEventHandler(async (event) => {
  const feed = await venueFeed(prisma, getRouterParam(event, 'slug'), {
    siteUrl: useRuntimeConfig(event).public.siteUrl,
    now: new Date(),
  })
  return sendCalendar(event, feed, 'public')
})
