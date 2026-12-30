// Finishing what a visitor clicked before signing in, and the links that ask
// a visitor to act.
//
// When a signed-out visitor clicks something that needs an account, the
// button saves what they clicked here, in this browser, before sending them
// to sign in. Back on that page signed in, it is done once and confirmed.
// Only a record a button saved is ever acted on: an address can ask (the
// ?do= links below), never act.

export type ActionKind = 'add-venue' | 'follow-artist' | 'interested' | 'going' | 'my-venues'

const KINDS: readonly ActionKind[] = ['add-venue', 'follow-artist', 'interested', 'going', 'my-venues']

export interface PendingAction {
  kind: ActionKind
  /** The venue, artist or event; empty for my-venues */
  id: string
  name: string
  slug?: string
  /** The page it was clicked on, without its query */
  path: string
}

interface StoredAction extends PendingAction {
  savedAt: number
}

interface KeyStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const KEY = 'signin-action'

/** Long enough to sign in, check email and come back; not a day later */
export const PENDING_LIFETIME_MS = 30 * 60 * 1000

export function savePending(storage: KeyStore, action: PendingAction, now = Date.now()): void {
  const stored: StoredAction = { ...action, savedAt: now }
  storage.setItem(KEY, JSON.stringify(stored))
}

function read(storage: KeyStore, now: number): StoredAction | null {
  let stored: Partial<StoredAction>
  try {
    stored = JSON.parse(storage.getItem(KEY) ?? 'null') ?? {}
  } catch {
    storage.removeItem(KEY)
    return null
  }
  const valid = KINDS.includes(stored.kind as ActionKind)
    && typeof stored.id === 'string'
    && typeof stored.name === 'string'
    && typeof stored.path === 'string'
    && typeof stored.savedAt === 'number'
    && now - stored.savedAt <= PENDING_LIFETIME_MS
  if (!valid) {
    storage.removeItem(KEY)
    return null
  }
  return stored as StoredAction
}

function bare({ savedAt: _savedAt, ...action }: StoredAction): PendingAction {
  return action
}

/** The action waiting, if any, left in place */
export function peekPending(storage: KeyStore, now = Date.now()): PendingAction | null {
  const stored = read(storage, now)
  return stored ? bare(stored) : null
}

// The pages a visitor passes through while signing in, where the action waits
const SIGN_IN_STEPS = ['/login', '/register', '/choose-area', '/auth/verify']

/**
 * At a signed-in page: the action, if it was saved for this page, taken so it
 * is done once. On any other page it is dropped, so an abandoned sign-in
 * leaves nothing behind for a later visit or the next person to sign in on
 * this browser. While still on the way through signing in, it waits.
 */
export function settlePending(storage: KeyStore, path: string, now = Date.now()): PendingAction | null {
  if (SIGN_IN_STEPS.includes(path)) return null
  const stored = read(storage, now)
  if (!stored) return null
  storage.removeItem(KEY)
  return stored.path === path ? bare(stored) : null
}

export function clearPending(storage: KeyStore): void {
  storage.removeItem(KEY)
}

export function signInHeadline(action: PendingAction | null): string {
  if (!action) return 'Sign in'
  switch (action.kind) {
    case 'add-venue': return `Sign in to add ${action.name} to your venues`
    case 'follow-artist': return `Sign in to follow ${action.name}`
    case 'interested': return `Sign in to say you are interested in ${action.name}`
    case 'going': return `Sign in to say you are going to ${action.name}`
    case 'my-venues': return 'Sign in to see your venues'
  }
}

export function doneMessage(action: PendingAction): string {
  switch (action.kind) {
    case 'add-venue': return `Added ${action.name} to your venues`
    case 'follow-artist': return `Following ${action.name}`
    case 'interested': return `Marked interested in ${action.name}`
    case 'going': return `Marked going to ${action.name}`
    case 'my-venues': return 'Showing your venues'
  }
}

export type LinkPage = 'venue' | 'artist' | 'event'

// What each page's ?do= may ask; only adding, and only for the page's own item
const LINK_ACTIONS: Record<LinkPage, Record<string, ActionKind>> = {
  venue: { add: 'add-venue' },
  artist: { follow: 'follow-artist' },
  event: { interested: 'interested', going: 'going' },
}

export function linkAction(query: Record<string, unknown>, page: LinkPage): ActionKind | null {
  const asked = query.do
  if (typeof asked !== 'string') return null
  return Object.hasOwn(LINK_ACTIONS[page], asked) ? LINK_ACTIONS[page][asked]! : null
}

/** The address of a page that asks its visitor to do this: the other way round from linkAction */
export function askLink(pageUrl: string, page: LinkPage, kind: ActionKind): string {
  const asked = Object.entries(LINK_ACTIONS[page]).find(([, does]) => does === kind)?.[0]
  return asked ? `${pageUrl}?do=${asked}` : pageUrl
}

export function linkPrompt(kind: ActionKind, name: string): string {
  switch (kind) {
    case 'add-venue': return `Add ${name} to your venues?`
    case 'follow-artist': return `Follow ${name}?`
    case 'interested': return `Interested in ${name}?`
    case 'going': return `Going to ${name}?`
    case 'my-venues': return 'See your venues?'
  }
}

export function withoutLinkAction<T extends Record<string, unknown>>(query: T): Omit<T, 'do'> {
  const rest: Record<string, unknown> = { ...query }
  delete rest.do
  return rest as Omit<T, 'do'>
}
