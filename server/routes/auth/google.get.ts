import { sendRedirect, getQuery, getCookie, setCookie, deleteCookie } from 'h3'
import { prisma } from '../../utils/prisma'
import { needsAreaStep } from '../../utils/account-area'
import { provenAddress } from '../../utils/proven-address'
import { afterSignInPath } from '../../../shared/utils/chooseArea'
import { safeRedirectPath } from '../../../shared/utils/safeRedirect'

// The page to return to after signing in. It is kept in a cookie for the trip
// to Google and back: the OAuth state parameter cannot carry it, because
// nuxt-auth-utils sets state to its own random anti-forgery token.
const REDIRECT_COOKIE = 'auth-redirect'

const googleHandler = defineOAuthGoogleEventHandler({
  config: {
    scope: ['email', 'profile'],
  },
  async onSuccess(event, { user: googleUser }) {
    const redirectTo = safeRedirectPath(getCookie(event, REDIRECT_COOKIE))
    deleteCookie(event, REDIRECT_COOKIE, { path: '/' })
    const email = googleUser.email?.toLowerCase().trim()

    if (!email) {
      console.error('Google OAuth: No email returned from Google')
      return sendRedirect(event, '/login?error=no_email')
    }

    try {
      // Find existing user by email or Google ID
      let passwordRemoved = false
      let user = await prisma.user.findFirst({
        where: {
          OR: [
            { email },
            { googleId: googleUser.sub },
          ],
        },
      })

      if (user && !user.isActive) {
        return sendRedirect(event, '/login?error=account_disabled')
      }

      if (user) {
        // Update existing user with Google ID if not set, and ensure 'google' is in authMethods
        const updates: Record<string, unknown> = {}

        if (!user.googleId) {
          updates.googleId = googleUser.sub
        }

        // Google has checked its own address, which proves the account's only
        // when they are the same
        const proven = user.email.toLowerCase() === email ? provenAddress(user) : {}
        Object.assign(updates, proven)
        passwordRemoved = 'passwordHash' in proven

        const methods = 'passwordHash' in proven ? proven.authMethods : user.authMethods
        if (!methods.includes('google')) {
          updates.authMethods = [...methods, 'google']
        }

        // Update display name if not set
        if (!user.displayName && googleUser.name) {
          updates.displayName = googleUser.name
        }

        if (Object.keys(updates).length > 0) {
          user = await prisma.user.update({
            // Drop only the password that was read, not one reset at this moment
            where: { id: user.id, ...(passwordRemoved && { passwordHash: user.passwordHash }) },
            data: updates,
          })
        }
      } else {
        // Create new user
        user = await prisma.user.create({
          data: {
            email,
            googleId: googleUser.sub,
            displayName: googleUser.name || undefined,
            emailVerified: true,
            authMethods: ['google'],
          },
        })
      }

      const needsArea = await needsAreaStep(prisma, user)

      // Set user session
      await setUserSession(event, {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
        },
      })

      if (passwordRemoved) {
        // The page reads this once, to say so
        setCookie(event, 'password-removed', '1', { secure: !import.meta.dev, sameSite: 'lax', maxAge: 600, path: '/' })
      }

      return sendRedirect(event, afterSignInPath(redirectTo, needsArea))
    } catch (error) {
      console.error('Google OAuth error:', error)
      return sendRedirect(event, '/login?error=auth_failed')
    }
  },
  onError(event, error) {
    console.error('Google OAuth error:', error)
    return sendRedirect(event, '/login?error=auth_failed')
  },
})

export default defineEventHandler((event) => {
  const query = getQuery(event)
  // First visit, before the trip to Google: remember where to return to
  if (!query.code && !query.error) {
    const redirectTo = safeRedirectPath(query.redirect)
    if (redirectTo === '/') {
      deleteCookie(event, REDIRECT_COOKIE, { path: '/' })
    } else {
      setCookie(event, REDIRECT_COOKIE, redirectTo, {
        httpOnly: true,
        secure: !import.meta.dev,
        sameSite: 'lax',
        maxAge: 600,
        path: '/',
      })
    }
  }
  return googleHandler(event)
})
