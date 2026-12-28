import { describe, expect, it } from 'vitest'
import { coveredAreas, weeklyEmailStatus } from '../aboutPage'

const region = (name: string, slug: string, isPublic = true) => ({ name, slug, isPublic })

describe('coveredAreas', () => {
  it('links each area to its events, in a sentence', () => {
    const areas = coveredAreas([
      region('the Berkshires', 'in-the-berkshires'),
      region('the Hartford area', 'in-the-hartford-area'),
      region('the Pioneer Valley', 'pioneer-valley'),
    ])
    expect(areas).toEqual([
      { name: 'the Berkshires', to: '/?regions=in-the-berkshires', after: ', ' },
      { name: 'the Hartford area', to: '/?regions=in-the-hartford-area', after: ' and ' },
      { name: 'the Pioneer Valley', to: '/?regions=pioneer-valley', after: '' },
    ])
    expect(areas.map(a => a.name + a.after).join('')).toBe('the Berkshires, the Hartford area and the Pioneer Valley')
  })

  it('leaves out areas that are not open yet, which staff are also sent', () => {
    expect(coveredAreas([region('Boston', 'boston', false), region('the Pioneer Valley', 'pioneer-valley')]))
      .toEqual([{ name: 'the Pioneer Valley', to: '/?regions=pioneer-valley', after: '' }])
  })

  it('is empty when the list could not be loaded', () => {
    expect(coveredAreas(undefined)).toEqual([])
  })
})

describe('weeklyEmailStatus', () => {
  const account = { enableRecommendations: true, areaGetsMail: true, weeklyEmailReaches: true }

  it('is on only when the email really goes to the account', () => {
    expect(weeklyEmailStatus(account)).toBe('on')
  })

  it('is off when switched off, whatever else is missing', () => {
    expect(weeklyEmailStatus({ enableRecommendations: false, areaGetsMail: false, weeklyEmailReaches: false })).toBe('off')
  })

  it('needs an area, then a confirmed address', () => {
    expect(weeklyEmailStatus({ ...account, areaGetsMail: false, weeklyEmailReaches: false })).toBe('needs-area')
    expect(weeklyEmailStatus({ ...account, weeklyEmailReaches: false })).toBe('needs-confirming')
  })
})
