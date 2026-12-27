import { isEmailAddress } from '../../utils/email-address'
import { prisma } from '../../utils/prisma'
import { enforceAuthRateLimit } from '../../utils/auth-rate-limit'
import { sendSignInLink } from '../../utils/sign-in-link'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ email: string; redirect?: string }>(event)

  if (!isEmailAddress(body.email)) {
    throw createError({
      statusCode: 400,
      message: 'Valid email address is required',
    })
  }

  const email = body.email.toLowerCase().trim()
  enforceAuthRateLimit(event, 'magic-link', email)

  try {
    // Check if user exists, if not create them
    let user = await prisma.user.findUnique({
      where: { email },
    })

    if (!user) {
      user = await prisma.user.create({
        data: {
          email,
          emailVerified: false,
          authMethods: ['magic_link'],
        },
      })
    }

    await sendSignInLink(user, body.redirect)

    return {
      success: true,
      message: 'Magic link sent to your email',
    }
  } catch (error) {
    console.error('Error sending magic link:', error)
    throw createError({
      statusCode: 500,
      message: 'Failed to send magic link',
    })
  }
})
