import { describe, it, expect } from 'vitest'
import { followNote } from '../followNote'

const account = (over: Partial<{ artistAlerts: boolean; picks: boolean; confirmed: boolean; areaId: string | null; areaName: string | null }> = {}) =>
  ({ artistAlerts: true, picks: true, confirmed: true, areaId: 'pv', areaName: 'Pioneer Valley', ...over })

const SETTINGS = { label: 'Turn them on in Settings', to: '/settings' }
const CHOOSE = { label: 'Choose your area', to: '/choose-area' }

describe('the email note on an artist page', () => {
  it('makes the plain promise to a visitor who is signed out, with a Follow button', () => {
    expect(followNote('artist', null)).toEqual({
      text: 'Follow to get an email when they announce a show near you, and to see their shows in your Wednesday email.',
      follow: true,
    })
  })

  it('names the account’s area when alerts and picks are on', () => {
    expect(followNote('artist', account())).toEqual({
      text: 'Following sends you an email when they announce a show around Pioneer Valley, and lists their shows in your Wednesday email.',
    })
  })

  it('leaves out the Wednesday email when picks are off', () => {
    expect(followNote('artist', account({ picks: false }))).toEqual({
      text: 'Following sends you an email when they announce a show around Pioneer Valley.',
    })
  })

  it('says so when artist alerts are off, with the way to turn them on', () => {
    expect(followNote('artist', account({ artistAlerts: false }))).toEqual({
      text: 'Your artist alerts are off, so following won’t email you about new shows.',
      link: SETTINGS,
    })
  })

  it('asks for an area when the account has none', () => {
    expect(followNote('artist', account({ areaId: null, areaName: null }))).toEqual({
      text: 'Choose your area to get emails about events near you.',
      link: CHOOSE,
    })
  })

  it('does not promise emails for choosing an area when artist alerts are off', () => {
    expect(followNote('artist', account({ areaId: null, areaName: null, artistAlerts: false }))).toEqual({
      text: 'Your artist alerts are off, so following won’t email you about new shows.',
      link: SETTINGS,
    })
  })

  it('leaves out the Wednesday email until the address is confirmed', () => {
    expect(followNote('artist', account({ confirmed: false }))).toEqual({
      text: 'Following sends you an email when they announce a show around Pioneer Valley.',
    })
  })
})

describe('the email note on a venue page', () => {
  it('tells a signed-out visitor about the picks, with an Add to my venues button', () => {
    expect(followNote('venue', null)).toEqual({
      text: 'Events here are more likely to be in your Wednesday picks.',
      follow: true,
    })
  })

  it('tells an account with picks on the same, without a button', () => {
    expect(followNote('venue', account())).toEqual({ text: 'Events here are more likely to be in your Wednesday picks.' })
  })

  it('says so when the Wednesday email is off', () => {
    expect(followNote('venue', account({ picks: false }))).toEqual({
      text: 'Your Wednesday email is off.',
      link: { label: 'Turn it on in Settings', to: '/settings' },
    })
  })

  it('does not promise emails for choosing an area when the Wednesday email is off', () => {
    expect(followNote('venue', account({ areaId: null, areaName: null, picks: false }))?.text).toBe('Your Wednesday email is off.')
  })

  it('asks a visitor to confirm their address before promising picks', () => {
    expect(followNote('venue', account({ confirmed: false }))).toEqual({
      text: 'Confirm your email address to get the Wednesday email, where events here are more likely to be picked for you.',
    })
  })

  it('says nothing about picks for a venue outside the account’s area, which picks never include', () => {
    expect(followNote('venue', account(), 'berkshires')).toBeNull()
    expect(followNote('venue', account(), 'pv')).toEqual({ text: 'Events here are more likely to be in your Wednesday picks.' })
    expect(followNote('venue', null, 'berkshires')).toEqual({ text: 'Events here are more likely to be in your Wednesday picks.', follow: true })
  })

  it('asks for an area when the account has none', () => {
    expect(followNote('venue', account({ areaId: null, areaName: null }))).toEqual({
      text: 'Choose your area to get emails about events near you.',
      link: CHOOSE,
    })
  })

  it('ignores artist alerts, which do not apply to venues', () => {
    expect(followNote('venue', account({ artistAlerts: false }))?.text).toBe('Events here are more likely to be in your Wednesday picks.')
  })
})
