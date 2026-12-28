import { createConfirmToken } from './confirm-address-token'
import { sendConfirmAddressEmail } from './email'

/**
 * Email an account a link that confirms its address and does nothing else: it
 * signs nobody in, because whoever signed up may not own the address.
 * Rejects when the email is not sent.
 */
export async function sendConfirmAddressLink(user: { id: string; email: string }): Promise<void> {
  const token = createConfirmToken(user, process.env.NUXT_SESSION_PASSWORD ?? '')
  const baseUrl = useRuntimeConfig().public.siteUrl || `http://localhost:${process.env.PORT || 3000}`
  await sendConfirmAddressEmail(user.email, `${baseUrl}/auth/confirm?token=${token}`)
}
