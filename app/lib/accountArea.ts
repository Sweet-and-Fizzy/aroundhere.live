// The account area's pages, in the order the side list and the account menu
// show them, and where the pages it replaced now lead. Pure; the list, the
// menu and the redirects all read from here so they cannot drift apart.
import type { LocationQuery } from 'vue-router'
import type { NavLink } from './siteNav'

export interface AccountGroup {
  heading: string
  links: NavLink[]
}

export const ACCOUNT_GROUPS: AccountGroup[] = [
  {
    heading: 'For you',
    links: [
      { label: 'What you like', icon: 'i-heroicons-heart', to: '/account/likes' },
      { label: 'Wednesday email', icon: 'i-heroicons-envelope', to: '/account/email' },
      { label: 'Saved events', icon: 'i-heroicons-star', to: '/account/saved' },
      { label: 'Calendar', icon: 'i-heroicons-calendar-days', to: '/account/calendar' },
    ],
  },
  {
    heading: 'Account',
    links: [
      { label: 'Events you added', icon: 'i-heroicons-ticket', to: '/account/added' },
      { label: 'Profile', icon: 'i-heroicons-user-circle', to: '/account/profile' },
    ],
  },
]

/**
 * Where an address from before the account area leads now, query kept. Emails
 * already sent link to /settings to unsubscribe or change area, so that goes
 * to the Wednesday email page; a finished email change goes to the profile.
 */
export function oldAccountAddress(path: string, query: LocationQuery): { path: string; query: LocationQuery } | null {
  switch (path.replace(/\/+$/, '')) {
    case '/interests': return { path: '/account/likes', query }
    case '/my-events': return { path: '/account/added', query }
    case '/settings': return { path: query.emailChanged === 'true' ? '/account/profile' : '/account/email', query }
    default: return null
  }
}

/** What the Wednesday email page says about the area its emails cover. */
export function emailAreaLine(account: { anyOn: boolean; areaName: string | null; areaGetsMail: boolean }): { text: string; link: string } | null {
  if (!account.anyOn) return null
  if (!account.areaName) return { text: 'Your emails start once you\'ve chosen an area.', link: 'Choose your area' }
  return {
    text: account.areaGetsMail
      ? `Your emails cover ${account.areaName}.`
      : `We aren't sending emails for ${account.areaName} at the moment.`,
    link: 'Change your area',
  }
}
