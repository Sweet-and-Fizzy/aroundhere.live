import prisma from '../../../utils/prisma'
import { personalFeed } from '../../../utils/calendar-feed'
import { sendCalendar } from '../../../utils/calendar-response'

/**
 * An account's own calendar, for calendar programs that cannot sign in: the
 * key in the address says whose it is.
 * GET /feeds/<key>/calendar.ics
 */
export default defineEventHandler(async (event) => {
  const feed = await personalFeed(prisma, getRouterParam(event, 'key'), {
    siteUrl: useRuntimeConfig(event).public.siteUrl,
    now: new Date(),
  })
  return sendCalendar(event, feed, 'private')
})
