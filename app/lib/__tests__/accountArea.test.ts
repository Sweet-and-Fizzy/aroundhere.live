import { describe, expect, it } from 'vitest'
import { ACCOUNT_GROUPS, oldAccountAddress, emailAreaLine } from '../accountArea'

describe('the account area', () => {
  it('lists its pages in two groups', () => {
    expect(ACCOUNT_GROUPS.map(g => [g.heading, g.links.map(l => l.label)])).toEqual([
      ['For you', ['What you like', 'Wednesday email', 'Saved events', 'Calendar']],
      ['Account', ['Events you added', 'Profile']],
    ])
  })
})

describe('old addresses', () => {
  it('go to their new pages and keep the query', () => {
    expect(oldAccountAddress('/interests', {})).toEqual({ path: '/account/likes', query: {} })
    expect(oldAccountAddress('/my-events', { a: '1' })).toEqual({ path: '/account/added', query: { a: '1' } })
    expect(oldAccountAddress('/settings', { utm: 'x' })).toEqual({ path: '/account/email', query: { utm: 'x' } })
  })

  it('send a finished email change to the profile page', () => {
    expect(oldAccountAddress('/settings', { emailChanged: 'true' })).toEqual({ path: '/account/profile', query: { emailChanged: 'true' } })
  })

  it('go to the email page for any other emailChanged', () => {
    expect(oldAccountAddress('/settings', { emailChanged: 'false' })?.path).toBe('/account/email')
  })

  it('are recognised with a trailing slash', () => {
    expect(oldAccountAddress('/settings/', {})).toEqual({ path: '/account/email', query: {} })
  })

  it('leave other addresses alone', () => {
    expect(oldAccountAddress('/venues', {})).toBeNull()
  })
})

describe('emailAreaLine', () => {
  const account = { anyOn: true, areaName: 'the Berkshires', areaGetsMail: true }

  it('says which area the emails cover', () => {
    expect(emailAreaLine(account)).toEqual({ text: 'Your emails cover the Berkshires.', link: 'Change your area' })
  })

  it('asks for an area when there is none', () => {
    expect(emailAreaLine({ ...account, areaName: null, areaGetsMail: false })).toEqual({ text: 'Your emails start once you\'ve chosen an area.', link: 'Choose your area' })
  })

  it('does not claim emails for an area that gets none', () => {
    expect(emailAreaLine({ ...account, areaGetsMail: false })).toEqual({ text: 'We aren\'t sending emails for the Berkshires at the moment.', link: 'Change your area' })
  })

  it('says nothing about emails that are all switched off', () => {
    expect(emailAreaLine({ ...account, anyOn: false })).toBeNull()
  })
})
