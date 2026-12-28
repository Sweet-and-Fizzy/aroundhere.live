import { getRequestIP } from 'h3'
import type { VenueReportReason } from '@prisma/client'
import prisma from '../../../utils/prisma'
import { checkRateLimit } from '../../../utils/rate-limit'
import { notifyVenueReport } from '../../../services/notifications'
import { regionAccess } from '../../../utils/region-visibility'
import { readReport } from '../../../../shared/utils/reports'

// A visitor reports a problem with a venue's page. Anyone may, as with
// events, within the same hourly limits.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Venue ID is required' })
  }

  const session = await getUserSession(event)
  const userId = session?.user?.id as string | undefined
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'

  // Signed out: five an hour from one address. Signed in: twenty an hour
  // for the account. Both shared with the other kind of report.
  const allowed = userId
    ? checkRateLimit(`report:user:${userId}`, 20, 3600_000)
    : checkRateLimit(`report:${ip}`, 5, 3600_000)
  if (!allowed) {
    throw createError({ statusCode: 429, message: 'Too many reports. Please try again later.' })
  }


  const report = readReport(await readBody(event), 'venue')
  if (!report) {
    throw createError({ statusCode: 400, message: 'Choose what is wrong' })
  }

  const access = await regionAccess(event)
  const venue = await prisma.venue.findFirst({
    where: { id, ...access.venue },
    select: { id: true, name: true, slug: true },
  })
  if (!venue) {
    throw createError({ statusCode: 404, message: 'Venue not found' })
  }

  await prisma.venueReport.create({
    data: {
      venueId: venue.id,
      userId: userId || null,
      reason: report.reason as VenueReportReason,
      message: report.message,
      ipAddress: ip,
    },
  })

  let reporterEmail: string | null = null
  if (userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
    reporterEmail = user?.email || null
  }

  notifyVenueReport({
    venueName: venue.name,
    venueSlug: venue.slug,
    reason: report.reason,
    message: report.message,
    reporterEmail,
  }).catch(err => console.error('[VenueReport] Notification error:', err))

  return { success: true }
})
