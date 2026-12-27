import { Buffer } from 'node:buffer'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const CONFIRM_LINK_LIFETIME_MS = 24 * 60 * 60 * 1000

interface Account { id: string; email: string }

// Named for its purpose, so no other token signed with the same secret passes
function sign(user: Account, expires: string, secret: string): string {
  return createHmac('sha256', secret).update(`confirm-address\n${user.id}\n${user.email}\n${expires}`).digest('hex')
}

/**
 * A signed token that can only confirm one account's present address, for a
 * day. It is not stored: using it twice changes nothing more, and it stops
 * working if the address changes.
 */
export function createConfirmToken(user: Account, secret: string, now = new Date()): string {
  if (!secret) throw new Error('A secret is required')
  const expires = String(now.getTime() + CONFIRM_LINK_LIFETIME_MS)
  return `${user.id}.${expires}.${sign(user, expires, secret)}`
}

/** The account a token names. Nothing is proven until isConfirmToken says so. */
export function confirmTokenUser(token: string): string | null {
  return token.split('.')[0] || null
}

export function isConfirmToken(token: string, user: Account, secret: string, now = new Date()): boolean {
  const [id, expires, signature, ...rest] = token.split('.')
  if (!secret || id !== user.id || !expires || !signature || rest.length > 0) return false
  const given = Buffer.from(signature)
  const expected = Buffer.from(sign(user, expires, secret))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false
  return Number(expires) > now.getTime()
}
