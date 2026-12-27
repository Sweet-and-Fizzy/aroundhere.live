/**
 * POST /api/auth/confirm-address { token, password? }
 * Confirms an account's address from the emailed link, and signs nobody in.
 * The link shows who has the address. The account's own session, or its
 * password, shows it is the same person who signed up: without that, someone
 * could be led into approving a password that is not theirs (403).
 * It is a POST behind a button because mail scanners open links.
 */
import bcrypt from 'bcrypt'
import { confirmTokenUser, isConfirmToken } from '../../utils/confirm-address-token'
import { prisma } from '../../utils/prisma'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ token?: unknown; password?: unknown } | undefined>(event)
  const token = typeof body?.token === 'string' ? body.token : ''
  const id = confirmTokenUser(token)

  const user = id
    ? await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, isActive: true, emailVerified: true, passwordHash: true } })
    : null

  if (!user?.isActive || !isConfirmToken(token, user, process.env.NUXT_SESSION_PASSWORD ?? '')) {
    throw createError({ statusCode: 400, message: 'Invalid or expired link' })
  }

  // Nothing left to do, so nothing to ask for
  if (user.emailVerified) return { confirmed: true }

  const session = await getUserSession(event)
  if (session?.user?.id !== user.id) {
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!password || !user.passwordHash || !await bcrypt.compare(password, user.passwordHash)) {
      throw createError({ statusCode: 403, message: 'The password for this account is needed' })
    }
  }

  // The address again, in case it changed since it was read
  const { count } = await prisma.user.updateMany({ where: { id: user.id, email: user.email }, data: { emailVerified: true } })
  if (count === 0) throw createError({ statusCode: 400, message: 'Invalid or expired link' })
  return { confirmed: true }
})
