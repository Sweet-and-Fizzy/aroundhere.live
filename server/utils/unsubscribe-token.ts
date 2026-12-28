import { createHmac, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { UNSUBSCRIBE_KINDS, type UnsubscribeKind } from '../../shared/utils/unsubscribe'

// A weekly link signs the user id alone, as it always has, so links in weekly
// emails already sent keep working. Any other kind is named in the link and
// signed along with the id, so a link for one kind cannot be turned into a link
// for another.
function sign(userId: string, kind: UnsubscribeKind, secret: string): string {
  const signed = kind === 'weekly' ? userId : `${kind}\n${userId}`
  return createHmac('sha256', secret).update(signed).digest('hex')
}

function signedBy(signature: string, userId: string, kind: UnsubscribeKind, secret: string): boolean {
  const given = Buffer.from(signature)
  const expected = Buffer.from(sign(userId, kind, secret))
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** A signed, non-expiring token, so an email link can unsubscribe without a login. */
export function createUnsubscribeToken(userId: string, secret: string, kind: UnsubscribeKind = 'weekly'): string {
  if (!secret) throw new Error('An unsubscribe secret is required')
  const signature = sign(userId, kind, secret)
  return kind === 'weekly' ? `${userId}.${signature}` : `${userId}.${kind}.${signature}`
}

/** Returns whose link it is and which kind of mail it turns off, or null if the token isn't valid. */
export function verifyUnsubscribeToken(token: string, secret: string): { userId: string; kind: UnsubscribeKind } | null {
  const separator = token.lastIndexOf('.')
  if (!secret || separator < 1) return null

  const body = token.slice(0, separator)
  const signature = token.slice(separator + 1)

  for (const kind of UNSUBSCRIBE_KINDS) {
    if (kind === 'weekly' || !body.endsWith(`.${kind}`)) continue
    const userId = body.slice(0, -(kind.length + 1))
    if (userId && signedBy(signature, userId, kind, secret)) return { userId, kind }
  }

  return signedBy(signature, body, 'weekly', secret) ? { userId: body, kind: 'weekly' } : null
}
