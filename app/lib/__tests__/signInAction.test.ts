import { describe, it, expect, beforeEach } from 'vitest'
import { askLink,
  PENDING_LIFETIME_MS,
  doneMessage,
  linkAction,
  linkPrompt,
  peekPending,
  savePending,
  settlePending,
  clearPending,
  signInHeadline,
  withoutLinkAction,
  type PendingAction,
} from '../signInAction'

class MemoryStorage {
  data = new Map<string, string>()
  getItem(k: string) { return this.data.get(k) ?? null }
  setItem(k: string, v: string) { this.data.set(k, v) }
  removeItem(k: string) { this.data.delete(k) }
}

const NOW = 1_800_000_000_000
const ironHorse: PendingAction = { kind: 'add-venue', id: 'v1', name: 'Iron Horse Music Hall', slug: 'iron-horse', path: '/venues/iron-horse' }
let storage: MemoryStorage

beforeEach(() => {
  storage = new MemoryStorage()
})

describe('the action a visitor clicked before signing in', () => {
  it('is dropped once it is old, so a sign-in much later does nothing', () => {
    savePending(storage, ironHorse, NOW)
    expect(settlePending(storage, '/venues/iron-horse', NOW + PENDING_LIFETIME_MS + 1)).toBeNull()
    expect(storage.data.size).toBe(0)
  })

  it('ignores anything stored that is not one we saved', () => {
    storage.setItem('signin-action', '{"kind":"delete-account","id":"x","name":"x","path":"/","savedAt":1800000000000}')
    expect(settlePending(storage, '/', NOW)).toBeNull()
    storage.setItem('signin-action', 'not json')
    expect(peekPending(storage, NOW)).toBeNull()
  })

  it('can be looked at by the sign-in page without being used', () => {
    savePending(storage, ironHorse, NOW)
    expect(peekPending(storage, NOW)).toEqual(ironHorse)
    expect(settlePending(storage, '/venues/iron-horse', NOW)).toEqual(ironHorse)
  })
})

describe('settling the action at the first page after signing in', () => {
  it('gives it back on the page it was clicked on, once', () => {
    savePending(storage, ironHorse, NOW)
    expect(settlePending(storage, '/venues/iron-horse', NOW)).toEqual(ironHorse)
    expect(settlePending(storage, '/venues/iron-horse', NOW)).toBeNull()
  })

  it('drops it on any other page, so a later visit there does nothing', () => {
    savePending(storage, ironHorse, NOW)
    expect(settlePending(storage, '/', NOW)).toBeNull()
    expect(settlePending(storage, '/venues/iron-horse', NOW)).toBeNull()
  })

  it('keeps it through the steps of signing in', () => {
    savePending(storage, ironHorse, NOW)
    for (const step of ['/login', '/register', '/choose-area', '/auth/verify']) {
      expect(settlePending(storage, step, NOW)).toBeNull()
    }
    expect(settlePending(storage, '/venues/iron-horse', NOW)).toEqual(ironHorse)
  })

  it('can be cleared, as on signing out', () => {
    savePending(storage, ironHorse, NOW)
    clearPending(storage)
    expect(peekPending(storage, NOW)).toBeNull()
  })
})

describe('the sign-in headline', () => {
  it('names the action waiting', () => {
    expect(signInHeadline(ironHorse)).toBe('Sign in to add Iron Horse Music Hall to your venues')
    expect(signInHeadline({ ...ironHorse, kind: 'follow-artist', name: 'Lake Street Dive' })).toBe('Sign in to follow Lake Street Dive')
    expect(signInHeadline({ ...ironHorse, kind: 'interested', name: 'Fantastic Cat' })).toBe('Sign in to say you are interested in Fantastic Cat')
    expect(signInHeadline({ ...ironHorse, kind: 'going', name: 'Fantastic Cat' })).toBe('Sign in to say you are going to Fantastic Cat')
    expect(signInHeadline({ ...ironHorse, kind: 'my-venues' })).toBe('Sign in to see your venues')
  })

  it('is plain without one', () => {
    expect(signInHeadline(null)).toBe('Sign in')
  })
})

describe('the confirmation once it is done', () => {
  it('says what happened', () => {
    expect(doneMessage(ironHorse)).toBe('Added Iron Horse Music Hall to your venues')
    expect(doneMessage({ ...ironHorse, kind: 'follow-artist', name: 'Lake Street Dive' })).toBe('Following Lake Street Dive')
    expect(doneMessage({ ...ironHorse, kind: 'interested', name: 'Fantastic Cat' })).toBe('Marked interested in Fantastic Cat')
    expect(doneMessage({ ...ironHorse, kind: 'going', name: 'Fantastic Cat' })).toBe('Marked going to Fantastic Cat')
  })
})

describe('a link that asks the visitor to act', () => {
  it('asks only what fits the page', () => {
    expect(linkAction({ do: 'add' }, 'venue')).toBe('add-venue')
    expect(linkAction({ do: 'follow' }, 'artist')).toBe('follow-artist')
    expect(linkAction({ do: 'interested' }, 'event')).toBe('interested')
    expect(linkAction({ do: 'going' }, 'event')).toBe('going')
    expect(linkAction({ do: 'add' }, 'event')).toBeNull()
    expect(linkAction({ do: 'follow' }, 'venue')).toBeNull()
    expect(linkAction({ do: 'remove' }, 'venue')).toBeNull()
    expect(linkAction({ do: ['add', 'add'] }, 'venue')).toBeNull()
    expect(linkAction({}, 'venue')).toBeNull()
  })

  it('asks in a few words', () => {
    expect(linkPrompt('add-venue', 'Iron Horse Music Hall')).toBe('Add Iron Horse Music Hall to your venues?')
    expect(linkPrompt('follow-artist', 'Lake Street Dive')).toBe('Follow Lake Street Dive?')
    expect(linkPrompt('interested', 'Fantastic Cat')).toBe('Interested in Fantastic Cat?')
    expect(linkPrompt('going', 'Fantastic Cat')).toBe('Going to Fantastic Cat?')
  })

  it('comes off the address once answered, leaving the rest', () => {
    expect(withoutLinkAction({ do: 'add', ref: 'poster' })).toEqual({ ref: 'poster' })
  })
})

describe('a link to share that asks people to act', () => {
  const base = 'https://aroundhere.live'

  it.each([
    ['venue', 'add-venue', '/venues/iron-horse', '/venues/iron-horse?do=add'],
    ['artist', 'follow-artist', '/artists/a-band', '/artists/a-band?do=follow'],
  ] as const)('for a %s asks to %s, and is understood by the page it opens', (page, kind, path, expected) => {
    const link = askLink(base + path, page, kind)
    expect(link).toBe(base + expected)
    expect(linkAction(Object.fromEntries(new URL(link).searchParams), page)).toBe(kind)
  })

  it('is the plain page when that page cannot ask for it', () => {
    expect(askLink(`${base}/venues/iron-horse`, 'venue', 'going')).toBe(`${base}/venues/iron-horse`)
  })
})
