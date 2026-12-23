import bcrypt from 'bcrypt'
import { prisma } from '../../utils/prisma'
import { enforceAuthRateLimit } from '../../utils/auth-rate-limit'
import { assignRegionFromRequest } from '../../utils/assign-user-region'

const BCRYPT_ROUNDS = 12
const MIN_PASSWORD_LENGTH = 8

export default defineEventHandler(async (event) => {
  const body = await readBody<{ email: string; password: string }>(event)

  // Validate email
  if (!body.email || !body.email.includes('@')) {
    throw createError({
      statusCode: 400,
      message: 'Valid email address is required',
    })
  }

  // Validate password
  if (!body.password || body.password.length < MIN_PASSWORD_LENGTH) {
    throw createError({
      statusCode: 400,
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    })
  }

  const email = body.email.toLowerCase().trim()
  enforceAuthRateLimit(event, 'register', email)

  try {
    // Hash the password
    const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS)

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
    })

    let user

    if (existingUser) {
      // Never change or sign in to an existing account from here: the caller
      // has not shown they own the address. Someone whose account has no
      // password yet adds one through the emailed reset link. The answer is
      // the same whether or not the account has a password.
      throw createError({
        statusCode: 400,
        message: 'An account with this email already exists. Please login instead, or use "Forgot password" to set a password.',
      })
    } else {
      // Create new user with password
      user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          emailVerified: false,
          authMethods: ['password'],
        },
      })
    }

    await assignRegionFromRequest(prisma, event, user)

    // Auto-login: set user session
    await setUserSession(event, {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    })

    return {
      success: true,
      message: 'Account created successfully',
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
    }
  } catch (error: unknown) {
    // Re-throw if it's already a createError
    if (error && typeof error === 'object' && 'statusCode' in error) {
      throw error
    }

    console.error('Error registering user:', error)
    throw createError({
      statusCode: 500,
      message: 'Failed to create account',
    })
  }
})
