/**
 * POST /api/user/confirm-email-link
 * Emails the signed-in account a sign-in link at its own address; opening it
 * confirms the address, which the weekly email needs. The address comes from
 * the account and nothing is read from the request. It shares the sign-in
 * link's limits.
 */
import prisma from '../../utils/prisma'
import { enforceAuthRateLimit } from '../../utils/auth-rate-limit'
import { sendSignInLink } from '../../utils/sign-in-link'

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
    await sendSignInLink(user)
  } catch (error) {
    console.error('Error sending confirmation link:', error)
    throw createError({ statusCode: 500, message: 'Failed to send the link' })
  }
  return { sent: true }
})
