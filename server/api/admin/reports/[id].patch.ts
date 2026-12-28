import { prisma } from '../../../utils/prisma'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user?.role || !['ADMIN', 'MODERATOR'].includes(session.user.role as string)) {
    throw createError({ statusCode: 403, message: 'Admin access required' })
  }

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Report ID is required' })
  }

  const body = await readBody(event)
  const { status, adminNote, kind } = body || {}

  if (!status || !['RESOLVED', 'DISMISSED'].includes(status)) {
    throw createError({ statusCode: 400, message: 'Valid status required (RESOLVED or DISMISSED)' })
  }

  const data = {
    status,
    adminNote: typeof adminNote === 'string' && adminNote.trim() ? adminNote.trim().slice(0, 1000) : null,
    resolvedBy: session.user.id as string,
    resolvedAt: new Date(),
  }

  // Only an open report is resolved or dismissed, so who dealt with it first stands
  const where = { id, status: 'OPEN' as const }
  const { count } = kind === 'venue'
    ? await prisma.venueReport.updateMany({ where, data })
    : await prisma.eventReport.updateMany({ where, data })
  if (count === 0) {
    throw createError({ statusCode: 409, message: 'This report is not open' })
  }

  return { success: true }
})
