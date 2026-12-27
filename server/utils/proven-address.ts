interface Account { emailVerified: boolean; passwordHash: string | null; authMethods: string[] }

/**
 * Ends what whoever signed up could still use after losing the password: a
 * change of address waiting in their own inbox, and the calendar feed's key.
 */
export const END_EARLIER_ACCESS = {
  calendarFeedKey: null,
  loginTokens: { deleteMany: { email: { startsWith: 'change:' } } },
}

type Proven = { emailVerified?: true } | ({ emailVerified: true; passwordHash: null; authMethods: string[] } & typeof END_EARLIER_ACCESS)

/**
 * What to save when someone proves they own an account's address by opening an
 * emailed sign-in link or signing in with Google. A password set before the
 * address was confirmed may be someone else's, so it is dropped.
 */
export function provenAddress(user: Account): Proven {
  if (user.emailVerified) return {}
  if (!user.passwordHash) return { emailVerified: true }
  return {
    emailVerified: true,
    passwordHash: null,
    authMethods: user.authMethods.filter(method => method !== 'password'),
    ...END_EARLIER_ACCESS,
  }
}
