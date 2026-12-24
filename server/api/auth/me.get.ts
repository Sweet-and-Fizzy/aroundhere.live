import { prisma } from '../../utils/prisma'
import { needsAreaStep } from '../../utils/account-area'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)

  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Not authenticated',
    })
  }

  // Read each time, not kept in the session: an area can be hidden or retired
  // after someone signs in
  const account = await prisma.user.findUnique({
    where: { id: session.user.id as string },
    select: { regionId: true },
  })

  return {
    user: session.user,
    needsArea: account
      ? await needsAreaStep(prisma, { regionId: account.regionId, role: session.user.role as string | undefined })
      : false,
  }
})
