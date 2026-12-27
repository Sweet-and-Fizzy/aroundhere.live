import bcrypt from 'bcrypt'
import { prisma } from '../../utils/prisma'
import { END_EARLIER_ACCESS } from '../../utils/proven-address'
import { needsAreaStep } from '../../utils/account-area'

const BCRYPT_ROUNDS = 12
const MIN_PASSWORD_LENGTH = 8

export default defineEventHandler(async (event) => {
  const body = await readBody<{ token: string; password: string }>(event)

  if (!body.token) {
    throw createError({
      statusCode: 400,
      message: 'Reset token is required',
    })
  }

  if (!body.password || body.password.length < MIN_PASSWORD_LENGTH) {
    throw createError({
      statusCode: 400,
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    })
  }

  try {
    // Find the reset token
    const resetToken = await prisma.passwordResetToken.findUnique({
      where: { token: body.token },
      include: { user: true },
    })

    if (!resetToken) {
      throw createError({
        statusCode: 400,
        message: 'Invalid or expired reset link',
      })
    }

    // Check if token has expired
    if (resetToken.expiresAt < new Date()) {
      // Delete expired token
      await prisma.passwordResetToken.delete({
        where: { id: resetToken.id },
      })

      throw createError({
        statusCode: 400,
        message: 'Reset link has expired. Please request a new one.',
      })
    }

    // Hash the new password
    const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS)

    // Update user's password and ensure 'password' is in authMethods
    const authMethods = resetToken.user.authMethods.includes('password')
      ? resetToken.user.authMethods
      : [...resetToken.user.authMethods, 'password']

    const user = await prisma.user.update({
      where: { id: resetToken.userId },
      data: {
        passwordHash,
        authMethods,
        // The link was emailed to this address, so opening it proves it
        ...(resetToken.email.toLowerCase() === resetToken.user.email.toLowerCase() && !resetToken.user.emailVerified && {
          emailVerified: true,
          ...END_EARLIER_ACCESS,
        }),
      },
    })

    // Delete the used token
    await prisma.passwordResetToken.delete({
      where: { id: resetToken.id },
    })

    const needsArea = await needsAreaStep(prisma, user)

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
      message: 'Password has been reset successfully',
      needsArea,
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

    console.error('Error resetting password:', error)
    throw createError({
      statusCode: 500,
      message: 'Failed to reset password',
    })
  }
})
