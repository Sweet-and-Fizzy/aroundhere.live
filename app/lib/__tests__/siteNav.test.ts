import { describe, it, expect } from 'vitest'
import { MAIN_LINKS, accountLinks, adminLinks, linkState, phoneMenu } from '../siteNav'

const visitor = null
const member = { email: 'sam@example.com', role: 'USER' }
const moderator = { email: 'mod@example.com', role: 'MODERATOR' }
const admin = { email: 'admin@example.com', role: 'ADMIN' }

const labels = (links: { label: string }[]) => links.map(l => l.label)

describe('the main links', () => {
  it('are Events, Venues, Playlist, About and Contact, in that order', () => {
    expect(MAIN_LINKS.map(l => [l.label, l.to])).toEqual([
      ['Events', '/'],
      ['Venues', '/venues'],
      ['Playlist', '/playlist'],
      ['About', '/how-it-works'],
      ['Contact', '/contact'],
    ])
  })
})

describe('which link is current', () => {
  it('marks the link whose page is open', () => {
    expect(linkState('/', '/')).toBe('page')
    expect(linkState('/venues', '/venues')).toBe('page')
    expect(linkState('/how-it-works', '/how-it-works')).toBe('page')
  })

  it('ignores a trailing slash', () => {
    expect(linkState('/venues', '/venues/')).toBe('page')
  })

  it('marks a link as the section for the pages beneath it', () => {
    expect(linkState('/venues', '/venues/iron-horse')).toBe('section')
    expect(linkState('/admin/venues', '/admin/venues/abc/edit')).toBe('section')
  })

  it('counts an event page as part of Events', () => {
    expect(linkState('/', '/events/darlingside-dec-26')).toBe('section')
  })

  it('leaves Events unmarked on every other page', () => {
    expect(linkState('/', '/venues')).toBeNull()
    expect(linkState('/', '/artists/darlingside')).toBeNull()
    expect(linkState('/', '/account/email')).toBeNull()
  })

  it('does not match a page that only starts with the same letters', () => {
    expect(linkState('/venues', '/venues-near-me')).toBeNull()
    expect(linkState('/admin/venues', '/admin/venue-claims')).toBeNull()
  })

  it('marks exactly one main link on any page under one', () => {
    for (const path of ['/', '/venues/iron-horse', '/playlist', '/how-it-works', '/contact', '/events/x']) {
      expect(MAIN_LINKS.filter(l => linkState(l.to, path)).length, path).toBe(1)
    }
  })
})

describe('account links', () => {
  it('are empty for a visitor who is not signed in', () => {
    expect(accountLinks(visitor)).toEqual([])
    expect(adminLinks(visitor)).toEqual([])
  })

  it('give a signed-in person their pages, without About, which is a main link now', () => {
    expect(accountLinks(member).map(l => l.to)).toEqual(['/account/likes', '/account/email', '/account/saved', '/account/calendar', '/account/added', '/account/profile', '/events/submit'])
    expect(accountLinks(member).map(l => l.to)).not.toContain('/how-it-works')
  })

  it('show no admin pages to an ordinary account', () => {
    expect(adminLinks(member)).toEqual([])
  })

  it('show a moderator the admin pages except Users', () => {
    const links = adminLinks(moderator).map(l => l.to)
    expect(links).toContain('/admin/submissions')
    expect(links).toContain('/admin/regions')
    expect(links).not.toContain('/admin/users')
  })

  it('show admins and moderators the list of held listings', () => {
    expect(adminLinks(moderator).map(l => l.to)).toContain('/admin/events/held')
    expect(adminLinks(admin).map(l => l.to)).toContain('/admin/events/held')
  })

  it('show an admin the Users page too', () => {
    expect(adminLinks(admin).map(l => l.to)).toEqual([...adminLinks(moderator).map(l => l.to), '/admin/users'])
  })
})

describe('the phone menu', () => {
  it('offers a visitor the pages and Sign in', () => {
    const menu = phoneMenu(visitor)
    expect(menu.map(s => s.id)).toEqual(['pages', 'account'])
    expect(labels(menu[0]!.links)).toEqual(['Events', 'Venues', 'Playlist', 'About', 'Contact'])
    expect(menu[1]).toMatchObject({ links: [{ label: 'Sign in', to: '/login' }], signOut: false })
    expect(menu[1]!.heading).toBeUndefined()
  })

  it('offers a signed-in person their account pages and Sign out', () => {
    const account = phoneMenu(member).find(s => s.id === 'account')!
    expect(account.heading).toBe('Your account')
    expect(account.note).toBe('sam@example.com')
    expect(account.links).toEqual(accountLinks(member))
    expect(account.signOut).toBe(true)
    expect(labels(account.links)).not.toContain('Sign in')
  })

  it('adds the admin pages only for admins and moderators', () => {
    expect(phoneMenu(member).some(s => s.id === 'admin')).toBe(false)
    const adminSection = phoneMenu(admin).find(s => s.id === 'admin')!
    expect(adminSection.heading).toBe('Admin')
    expect(adminSection.links).toEqual(adminLinks(admin))
    expect(phoneMenu(moderator).find(s => s.id === 'admin')!.links).toEqual(adminLinks(moderator))
  })

  it('has no area choice in it', () => {
    for (const who of [visitor, member, admin]) {
      expect(phoneMenu(who).map(s => s.id)).not.toContain('area')
    }
  })
})
