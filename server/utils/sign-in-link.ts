import { randomBytes } from 'node:crypto'
import { prisma } from './prisma'
import { sendMagicLinkEmail } from './email'

const LINK_LIFETIME_MS = 15 * 60 * 1000

/**
 * Email a one-time sign-in link to an account's address. Opening it signs the
 * person in and confirms the address. `redirect` is where the link leads
 * after sign-in; the page that receives it only follows a path on this site.
 */
export async function sendSignInLink(user: { id: string; email: string }, redirect?: string): Promise<void> {
  const token = randomBytes(32).toString('hex')

  await prisma.loginToken.create({
    data: {
      token,
      email: user.email,
      userId: user.id,
      expiresAt: new Date(Date.now() + LINK_LIFETIME_MS),
    },
  })

  const config = useRuntimeConfig()
  const baseUrl = config.public.siteUrl || `http://localhost:${process.env.PORT || 3000}`
  const redirectParam = redirect ? `&redirect=${encodeURIComponent(redirect)}` : ''
  const { success } = await sendMagicLinkEmail(user.email, `${baseUrl}/auth/verify?token=${token}${redirectParam}`)
  // Said to the person, who would otherwise wait for a link that isn't coming
  if (!success) throw new Error('The sign-in link could not be emailed')
}
