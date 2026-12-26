import prisma from '../../../../utils/prisma'
import { publicListingConditions } from '../../../../utils/event-query'
import { icalEventSelect, toIcalEvent } from '../../../../utils/calendar-feed'
import { buildCalendar } from '../../../../utils/ical'

/**
 * One event as a calendar file to add to a calendar. The same listing rules as
 * the calendar feeds: an event that is not open to everyone is not found,
 * whoever asks.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')

  if (!slug) {
    throw createError({
      statusCode: 400,
      message: 'Event slug is required',
    })
  }

  const eventData = await prisma.event.findFirst({
    where: { AND: [{ slug }, ...publicListingConditions()] },
    select: icalEventSelect,
  })

  if (!eventData) {
    throw createError({
      statusCode: 404,
      message: 'Event not found',
    })
  }

  const row = toIcalEvent(eventData)
  const ics = buildCalendar({
    timezone: row.timezone,
    siteUrl: useRuntimeConfig(event).public.siteUrl,
    now: new Date(),
    events: [row],
  })

  setHeader(event, 'Content-Type', 'text/calendar; charset=utf-8')
  setHeader(event, 'Content-Disposition', `attachment; filename="${eventData.slug.replace(/[^A-Za-z0-9._-]/g, '')}.ics"`)

  return ics
})
