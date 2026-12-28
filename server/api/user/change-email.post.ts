import { getRequestIP } from 'h3'
import prisma from '../../utils/prisma'
import { isEmailAddress } from '../../utils/email-address'
import { checkRateLimit } from '../../utils/rate-limit'
import { randomBytes } from 'crypto'
import { sendEmailChangeEmail } from '../../utils/email'

const HOUR_MS = 60 * 60 * 1000
const MAX_PER_ACCOUNT_PER_HOUR = 3
const MAX_PER_IP_PER_HOUR = 10
const MAX_PER_ADDRESS_PER_HOUR = 3

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)

  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Authentication required',
    })
  }

  const userId = session.user.id as string
  const body = await readBody(event)
  const { newEmail } = body

  if (!newEmail || typeof newEmail !== 'string') {
    throw createError({
      statusCode: 400,
      message: 'New email address is required',
    })
  }

  // Basic email validation
  if (!isEmailAddress(newEmail) || newEmail !== newEmail.trim()) {
    throw createError({
      statusCode: 400,
      message: 'Invalid email address',
    })
  }

  const ip = getRequestIP(event, { xForwardedFor: true })
  const allowed = checkRateLimit(`change-email:user:${userId}`, MAX_PER_ACCOUNT_PER_HOUR, HOUR_MS)
    && (!ip || checkRateLimit(`change-email:ip:${ip}`, MAX_PER_IP_PER_HOUR, HOUR_MS))
    // However many accounts ask, one address is only written to so often
    && checkRateLimit(`change-email:to:${String(newEmail).toLowerCase()}`, MAX_PER_ADDRESS_PER_HOUR, HOUR_MS)
  if (!allowed) {
    throw createError({ statusCode: 429, message: 'Too many requests. Please try again later.' })
  }

  // Check if email is already in use
  const existingUser = await prisma.user.findUnique({
    where: { email: newEmail.toLowerCase() },
  })

  if (existingUser) {
    throw createError({
      statusCode: 400,
      message: 'This email address is already in use',
    })
  }

  // Generate verification token
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours

  // Store pending email change
  await prisma.loginToken.create({
    data: {
      userId,
      token,
      expiresAt,
      // Store the new email in a way we can retrieve it
      // We'll use a special prefix to identify email change tokens
      email: `change:${newEmail.toLowerCase()}`,
    },
  })

  // Send verification email
  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || 'https://aroundhere.live'
  const verifyUrl = `${baseUrl}/api/auth/verify-email-change?token=${token}`

  try {
    await sendEmailChangeEmail(newEmail.toLowerCase(), verifyUrl)
    return { success: true }
  } catch (error) {
    console.error('Failed to send email change verification:', error)
    throw createError({
      statusCode: 500,
      message: 'Failed to send verification email',
    })
  }
})
