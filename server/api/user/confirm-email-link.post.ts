/**
 * POST /api/user/confirm-email-link
 * Emails the signed-in account a link that confirms its own address, which the
 * weekly email needs. The address comes from the account and nothing is read
 * from the request. It shares the sign-in link's limits.
 */
import prisma from '../../utils/prisma'
import { enforceAuthRateLimit } from '../../utils/auth-rate-limit'
import { sendConfirmAddressLink } from '../../utils/confirm-address'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)

  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Authentication required',
    })
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id as string },
    select: { id: true, email: true, emailVerified: true },
  })
  if (!user) {
    throw createError({ statusCode: 401, message: 'Authentication required' })
  }
  if (user.emailVerified) return { sent: false }

  enforceAuthRateLimit(event, 'magic-link', user.email)

  try {
    await sendConfirmAddressLink(user)
  } catch (error) {
    console.error('Error sending confirmation link:', error)
    throw createError({ statusCode: 500, message: 'Failed to send the link' })
  }
  return { sent: true }
})
