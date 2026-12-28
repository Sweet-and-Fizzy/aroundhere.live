import { getRequestIP } from 'h3'
import type { EventReportReason } from '@prisma/client'
import { prisma } from '../../../utils/prisma'
import { checkRateLimit } from '../../../utils/rate-limit'
import { notifyEventReport } from '../../../services/notifications'
import { regionAccess } from '../../../utils/region-visibility'
import { readReport } from '../../../../shared/utils/reports'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Event ID is required' })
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

  const report = readReport(await readBody(event), 'event')
  if (!report) {
    throw createError({ statusCode: 400, message: 'Choose what is wrong' })
  }
  const { reason, message } = report

  // Verify event exists
  const access = await regionAccess(event)
  const eventRecord = await prisma.event.findFirst({
    where: { id, ...access.event },
    select: { id: true, title: true, slug: true },
  })

  if (!eventRecord) {
    throw createError({ statusCode: 404, message: 'Event not found' })
  }

  // Create report
  await prisma.eventReport.create({
    data: {
      eventId: id,
      userId: userId || null,
      reason: reason as EventReportReason,
      message,
      ipAddress: ip,
    },
  })

  // Get reporter email for notifications
  let reporterEmail: string | null = null
  if (userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    })
    reporterEmail = user?.email || null
  }

  // Notify admins
  notifyEventReport({
    eventTitle: eventRecord.title,
    eventSlug: eventRecord.slug,
    reason,
    message,
    reporterEmail,
  }).catch(err => console.error('[EventReport] Notification error:', err))

  return { success: true }
})
