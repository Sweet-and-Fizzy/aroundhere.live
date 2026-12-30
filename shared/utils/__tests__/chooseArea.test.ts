import { describe, it, expect } from 'vitest'
import { vi } from 'vitest'
import { CHOOSE_AREA_PATH, afterAreaChosenPath, afterSignInPath, areaGateTarget, areaPreselection, areaStepItems, areaStepSave, areaStepSplit, deviceArea, chooseAreaPath, needsAreaRedirect, resolveNeedsArea } from '../chooseArea'

describe('chooseAreaPath', () => {
  it('carries the page the person was heading to', () => {
    expect(chooseAreaPath('/events/some-show?tab=details')).toBe('/choose-area?redirect=%2Fevents%2Fsome-show%3Ftab%3Ddetails')
  })

  it('has no destination for the homepage or when none was given', () => {
    expect(chooseAreaPath('/')).toBe(CHOOSE_AREA_PATH)
    expect(chooseAreaPath(undefined)).toBe(CHOOSE_AREA_PATH)
  })

  it('drops a destination on another site', () => {
    expect(chooseAreaPath('https://evil.example/')).toBe(CHOOSE_AREA_PATH)
    expect(chooseAreaPath('//evil.example/')).toBe(CHOOSE_AREA_PATH)
  })

  it('never wraps itself, and keeps the page a step link was already carrying', () => {
    expect(chooseAreaPath('/choose-area')).toBe(CHOOSE_AREA_PATH)
    expect(chooseAreaPath('/choose-area?redirect=%2Fevents%2Fx')).toBe('/choose-area?redirect=%2Fevents%2Fx')
    expect(chooseAreaPath('/Choose-Area?redirect=/events/x')).toBe('/choose-area?redirect=%2Fevents%2Fx')
    expect(chooseAreaPath('/choose-area?redirect=%2F%2Fevil.example%2F')).toBe(CHOOSE_AREA_PATH)
  })
})

describe('needsAreaRedirect', () => {
  it('leads to the step from an ordinary page, keeping the destination', () => {
    expect(needsAreaRedirect('/my-events', '/my-events?tab=going')).toBe('/choose-area?redirect=%2Fmy-events%3Ftab%3Dgoing')
    expect(needsAreaRedirect('/', '/')).toBe('/choose-area')
  })

  it('leaves the step itself, settings and the sign-in pages reachable', () => {
    for (const path of ['/choose-area', '/settings', '/account/email', '/account/profile', '/login', '/register', '/auth/verify', '/forgot-password', '/reset-password', '/unsubscribe', '/privacy', '/contact', '/how-it-works']) {
      expect(needsAreaRedirect(path, path)).toBeNull()
    }
  })

  it('compares paths the way the router does, ignoring case and a trailing slash', () => {
    expect(needsAreaRedirect('/Settings', '/Settings')).toBeNull()
    expect(needsAreaRedirect('/CHOOSE-AREA', '/CHOOSE-AREA?redirect=/x')).toBeNull()
    expect(needsAreaRedirect('/settings/', '/settings/')).toBeNull()
    expect(needsAreaRedirect('/Auth/Verify', '/Auth/Verify?token=t')).toBeNull()
  })

  it('does not treat a page that merely starts with the same letters as exempt', () => {
    expect(needsAreaRedirect('/settings-old', '/settings-old')).toBe('/choose-area?redirect=%2Fsettings-old')
  })
})

describe('afterSignInPath', () => {
  it('goes by way of the step for an account with no area, keeping the destination', () => {
    expect(afterSignInPath('/my-events', true)).toBe('/choose-area?redirect=%2Fmy-events')
    expect(afterSignInPath(undefined, true)).toBe('/choose-area')
  })

  it('goes straight to the destination for an account with an area', () => {
    expect(afterSignInPath('/my-events?tab=going', false)).toBe('/my-events?tab=going')
    expect(afterSignInPath(undefined, false)).toBe('/')
  })

  it('keeps the inner destination when the session ran out on the step', () => {
    expect(afterSignInPath('/choose-area?redirect=/events/x', true)).toBe('/choose-area?redirect=%2Fevents%2Fx')
  })

  it('sends an account that already has an area past the step to the inner destination', () => {
    expect(afterSignInPath('/choose-area?redirect=/events/x', false)).toBe('/events/x')
    expect(afterSignInPath('/choose-area', false)).toBe('/')
  })

  it('never leaves the site', () => {
    expect(afterSignInPath('//evil.example/', false)).toBe('/')
    expect(afterSignInPath('https://evil.example/', false)).toBe('/')
    expect(afterSignInPath('/choose-area?redirect=//evil.example/', false)).toBe('/')
    expect(afterSignInPath('/choose-area?redirect=https%3A%2F%2Fevil.example', true)).toBe('/choose-area')
  })
})

describe('afterAreaChosenPath', () => {
  it('drops the area, towns and venues the address named, since the area just chosen decides where the list looks', () => {
    expect(afterAreaChosenPath('/?regions=pioneer-valley')).toBe('/')
    expect(afterAreaChosenPath('/events/a-show?area=pioneer-valley')).toBe('/events/a-show')
    expect(afterAreaChosenPath('/?regions=a,b&cities=Northampton&venues=iron-horse&venueIds=v1')).toBe('/')
  })

  it('keeps everything else in the address', () => {
    expect(afterAreaChosenPath('/?date=weekend&regions=pioneer-valley&types=MUSIC#list')).toBe('/?date=weekend&types=MUSIC#list')
    expect(afterAreaChosenPath('/my-events?tab=going')).toBe('/my-events?tab=going')
    expect(afterAreaChosenPath('/events/some-show')).toBe('/events/some-show')
  })

  it('is as careful about where it leads as afterSignInPath', () => {
    expect(afterAreaChosenPath('https://evil.example/?regions=x')).toBe('/')
    expect(afterAreaChosenPath('/login?regions=x')).toBe('/')
    expect(afterAreaChosenPath('/choose-area?redirect=%2F%3Fregions%3Dx%26q%3Djazz')).toBe('/?q=jazz')
    expect(afterAreaChosenPath(undefined)).toBe('/')
  })
})

describe('the account area without an area chosen', () => {
  it('leads to the step from the pages that need one', () => {
    for (const page of ['likes', 'saved', 'calendar', 'added']) {
      expect(needsAreaRedirect(`/account/${page}`, `/account/${page}`)).toBe(`/choose-area?redirect=%2Faccount%2F${page}`)
    }
  })
})

describe('areaGateTarget', () => {
  const needsArea = vi.fn(async () => true)

  it('leaves a signed-out visitor alone, without asking', async () => {
    expect(await areaGateTarget({ loggedIn: false, path: '/my-events', fullPath: '/my-events', needsArea })).toBeNull()
    expect(needsArea).not.toHaveBeenCalled()
  })

  it('leaves the open pages alone, without asking', async () => {
    expect(await areaGateTarget({ loggedIn: true, path: '/settings', fullPath: '/settings', needsArea })).toBeNull()
    expect(needsArea).not.toHaveBeenCalled()
  })

  it('leads a signed-in account with no area to the step', async () => {
    expect(await areaGateTarget({ loggedIn: true, path: '/my-events', fullPath: '/my-events?tab=going', needsArea }))
      .toBe('/choose-area?redirect=%2Fmy-events%3Ftab%3Dgoing')
  })

  it('lets an account with an area through', async () => {
    expect(await areaGateTarget({ loggedIn: true, path: '/my-events', fullPath: '/my-events', needsArea: async () => false })).toBeNull()
  })
})

describe('resolveNeedsArea', () => {
  it('asks the server and remembers an account that has an area', async () => {
    const ask = vi.fn(async () => false)
    expect(await resolveNeedsArea({ userId: 'u1', settledFor: null, ask })).toEqual({ needsArea: false, settledFor: 'u1' })
  })

  it('does not ask again for an account known to have an area', async () => {
    const ask = vi.fn(async () => true)
    expect(await resolveNeedsArea({ userId: 'u1', settledFor: 'u1', ask })).toEqual({ needsArea: false, settledFor: 'u1' })
    expect(ask).not.toHaveBeenCalled()
  })

  it('asks every time while the account has no area, so a choice made anywhere counts at once', async () => {
    const ask = vi.fn(async () => true)
    expect(await resolveNeedsArea({ userId: 'u1', settledFor: null, ask })).toEqual({ needsArea: true, settledFor: null })
  })

  it('asks again when a different account signs in', async () => {
    const ask = vi.fn(async () => true)
    expect(await resolveNeedsArea({ userId: 'u2', settledFor: 'u1', ask })).toEqual({ needsArea: true, settledFor: 'u1' })
    expect(ask).toHaveBeenCalledOnce()
  })

  it('lets the person through when the check fails, and remembers nothing', async () => {
    const ask = vi.fn(async () => { throw new Error('offline') })
    expect(await resolveNeedsArea({ userId: 'u1', settledFor: null, ask })).toEqual({ needsArea: false, settledFor: null })
  })

  it('has nothing to ask for a visitor who is not signed in', async () => {
    const ask = vi.fn(async () => true)
    expect(await resolveNeedsArea({ userId: undefined, settledFor: null, ask })).toEqual({ needsArea: false, settledFor: null })
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('areaStepSave', () => {
  it('sends the area alone when the email box was not touched, so the setting stays as it is on the account', () => {
    expect(areaStepSave({ areaId: 'pv', weeklyEmail: false, weeklyEmailAtLoad: false })).toEqual({ regionId: 'pv' })
    expect(areaStepSave({ areaId: 'pv', weeklyEmail: true, weeklyEmailAtLoad: true })).toEqual({ regionId: 'pv' })
  })

  it('does not turn the email back on for someone who unsubscribed while the step sat open', () => {
    // The box still shows ticked, as it was when the page loaded
    expect(areaStepSave({ areaId: 'pv', weeklyEmail: true, weeklyEmailAtLoad: true })).not.toHaveProperty('enableRecommendations')
  })

  it('turns the weekly email off when the box is unticked', () => {
    expect(areaStepSave({ areaId: 'pv', weeklyEmail: false, weeklyEmailAtLoad: true })).toEqual({ regionId: 'pv', enableRecommendations: false })
  })

  it('turns the weekly email on when the box is ticked', () => {
    expect(areaStepSave({ areaId: 'pv', weeklyEmail: true, weeklyEmailAtLoad: false })).toEqual({ regionId: 'pv', enableRecommendations: true })
  })
})

describe('recognising the step and the sign-in pages in a destination', () => {
  it('sees the step behind a fragment, a query or percent-encoding', () => {
    for (const disguised of ['/choose-area#x', '/choose-area?x=1', '/%63hoose-area', '/choose%2Darea', '/CHOOSE-AREA/', '/choose-area#/events/x']) {
      expect(chooseAreaPath(disguised)).toBe(CHOOSE_AREA_PATH)
      expect(afterSignInPath(disguised, false)).toBe('/')
      expect(needsAreaRedirect(disguised.split(/[?#]/)[0]!, disguised)).toBeNull()
    }
  })

  it('does not take a longer address that only starts the same way for the step', () => {
    expect(afterSignInPath('/choose-area-guide', false)).toBe('/choose-area-guide')
  })

  it('keeps the page carried by a disguised link to the step', () => {
    expect(afterSignInPath('/%63hoose-area?redirect=%2Fevents%2Fx', false)).toBe('/events/x')
    expect(afterSignInPath('/%63hoose-area?redirect=%2Fevents%2Fx', true)).toBe('/choose-area?redirect=%2Fevents%2Fx')
  })

  it.each([
    '/login',
    '/login?redirect=/my-events',
    '/register',
    '/auth/verify?token=abc',
    '/auth/google',
    '/forgot-password',
    '/reset-password?token=abc',
    '/Login#x',
    '/%6Cogin',
  ])('never lands on a sign-in page after signing in (%s)', (destination) => {
    expect(afterSignInPath(destination, false)).toBe('/')
    expect(afterSignInPath(destination, true)).toBe(CHOOSE_AREA_PATH)
    expect(afterSignInPath(`/choose-area?redirect=${encodeURIComponent(destination)}`, false)).toBe('/')
  })

  it.each([
    '/x/../login',
    '/%2e%2e/login',
    '/x/%2E%2E/login',
    '/./login',
    '/login;x',
    '/login;jsessionid=1?redirect=/x',
    '/events/../auth/verify?token=abc',
    '/x/..%2flogin',
    '/a/b/../../register',
  ])('sees a sign-in page behind dot segments or path parameters (%s)', (destination) => {
    expect(afterSignInPath(destination, false)).toBe('/')
    expect(afterSignInPath(destination, true)).toBe(CHOOSE_AREA_PATH)
  })

  it.each(['/x/../choose-area', '/./choose-area;x', '/%2e/choose-area?redirect=%2Fevents%2Fx'])('sees the step behind dot segments or path parameters (%s)', (destination) => {
    expect(chooseAreaPath(destination)).toMatch(/^\/choose-area(\?redirect=%2Fevents%2Fx)?$/)
    expect(afterSignInPath(destination, false)).not.toContain('choose-area')
  })

  it('gives back the address in its plain form', () => {
    expect(afterSignInPath('/events/./a/../some-show?tab=details#tickets', false)).toBe('/events/some-show?tab=details#tickets')
  })

  it('never leaves the site, however the address is dressed', () => {
    for (const destination of ['/\\evil.example/', '/..//evil.example/', '/%2F%2Fevil.example', '/x/..//evil.example/login']) {
      const out = afterSignInPath(destination, false)
      expect(out.startsWith('/')).toBe(true)
      expect(out.startsWith('//')).toBe(false)
      expect(new URL(out, 'https://aroundhere.live').origin).toBe('https://aroundhere.live')
    }
  })

  it('still carries an ordinary page, query and fragment included', () => {
    expect(afterSignInPath('/events/some-show?tab=details#tickets', false)).toBe('/events/some-show?tab=details#tickets')
    expect(afterSignInPath('/authors', false)).toBe('/authors')
  })

  it('falls back to the homepage for an address it cannot decode', () => {
    expect(afterSignInPath('/%E0%A4%A', false)).toBe('/')
  })
})

describe('areaPreselection', () => {
  const areas = [
    { id: 'b', name: 'the Berkshires', slug: 'berkshires' },
    { id: 'h', name: 'Hartford', slug: 'hartford' },
    { id: 'p', name: 'the Pioneer Valley', slug: 'pioneer-valley' },
  ]
  const onDevice = (slug: string) => ({ slug, fromDevice: true })

  it("starts on the account's own area, with no label", () => {
    expect(areaPreselection({ areas, currentId: 'h', suggestedId: 'p', pageArea: onDevice('berkshires') })).toEqual({ id: 'h' })
  })

  it('starts on the nearest area when the account has none', () => {
    expect(areaPreselection({ areas, currentId: null, suggestedId: 'p', pageArea: onDevice('berkshires') }))
      .toEqual({ id: 'p', label: 'Nearest to you' })
  })

  it('falls back to the area the device was showing when there is no suggestion', () => {
    expect(areaPreselection({ areas, currentId: null, suggestedId: null, pageArea: onDevice('berkshires') }))
      .toEqual({ id: 'b', label: 'The area you were looking at' })
  })

  it("starts on the site's default area with no reason given, on a device that has looked at nothing", () => {
    expect(areaPreselection({ areas, currentId: null, suggestedId: null, pageArea: { slug: 'pioneer-valley', fromDevice: false } }))
      .toEqual({ id: 'p' })
  })

  it('ignores an area on the page that is not among the public areas', () => {
    expect(areaPreselection({ areas, currentId: null, suggestedId: null, pageArea: onDevice('hidden-place') })).toBeNull()
  })

  it('ignores an account area or suggestion that is not in the list', () => {
    expect(areaPreselection({ areas, currentId: 'gone', suggestedId: 'also-gone', pageArea: onDevice('hartford') }))
      .toEqual({ id: 'h', label: 'The area you were looking at' })
  })

  it('starts on nothing when nothing is known', () => {
    expect(areaPreselection({ areas, currentId: null, suggestedId: null, pageArea: null })).toBeNull()
  })
})

describe('deviceArea', () => {
  const bounds = JSON.stringify({ north: 42.4, south: 42.2, east: -72.5, west: -72.7 })
  const filters = (regions: string[]) => JSON.stringify({ selectedRegions: regions, searchQuery: '' })

  it("is only the site's default when the device has stored nothing", () => {
    expect(deviceArea({ mapBounds: null, filters: null, siteSlug: 'pioneer-valley' })).toEqual({ slug: 'pioneer-valley', fromDevice: false })
  })

  it('is the one area named in the saved filters', () => {
    expect(deviceArea({ mapBounds: null, filters: filters(['berkshires']), siteSlug: 'pioneer-valley' }))
      .toEqual({ slug: 'berkshires', fromDevice: true })
  })

  it('is where the saved map sits when the filters name no single area', () => {
    for (const saved of [filters([]), filters(['berkshires', 'hartford']), null]) {
      expect(deviceArea({ mapBounds: bounds, filters: saved, siteSlug: 'hartford' })).toEqual({ slug: 'hartford', fromDevice: true })
    }
  })

  it('does not count saved filters that name no single area, without a map position', () => {
    expect(deviceArea({ mapBounds: null, filters: filters([]), siteSlug: 'pioneer-valley' })).toEqual({ slug: 'pioneer-valley', fromDevice: false })
  })

  it('does not count stored values it cannot read', () => {
    expect(deviceArea({ mapBounds: 'not json', filters: '{"selectedRegions":"x"}', siteSlug: 'pioneer-valley' }))
      .toEqual({ slug: 'pioneer-valley', fromDevice: false })
    expect(deviceArea({ mapBounds: '[]', filters: 'null', siteSlug: 'pioneer-valley' })).toEqual({ slug: 'pioneer-valley', fromDevice: false })
  })

  it('is nothing when the site has no area to show either', () => {
    expect(deviceArea({ mapBounds: null, filters: null, siteSlug: null })).toBeNull()
  })
})

describe('areaStepSplit', () => {
  const items = (count: number) => Array.from({ length: count }, (_, i) => ({ label: `Area ${i}`, value: `a${i}` }))

  it('shows every area when there are eight or fewer', () => {
    expect(areaStepSplit(items(8), false)).toEqual({ shown: items(8), more: 0 })
  })

  it('shows the first five of a long list, the pre-selected one leading, and counts the rest', () => {
    const split = areaStepSplit(items(14), false)
    expect(split.shown.map(item => item.value)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4'])
    expect(split.more).toBe(9)
  })

  it('shows them all once asked', () => {
    expect(areaStepSplit(items(14), true)).toEqual({ shown: items(14), more: 0 })
  })
})

describe('areaStepItems', () => {
  const areas = [
    { id: 'p', name: 'the Pioneer Valley', slug: 'pioneer-valley' },
    { id: 'h', name: 'Hartford', slug: 'hartford' },
    { id: 'b', name: 'the Berkshires', slug: 'berkshires' },
  ]

  it('lists areas in alphabetical order when nothing is pre-selected', () => {
    expect(areaStepItems(areas, null)).toEqual([
      { label: 'Hartford', value: 'h' },
      { label: 'The Berkshires', value: 'b' },
      { label: 'The Pioneer Valley', value: 'p' },
    ])
  })

  it('puts the pre-selected area first with its label, and the rest in alphabetical order', () => {
    expect(areaStepItems(areas, { id: 'p', label: 'Nearest to you' })).toEqual([
      { label: 'The Pioneer Valley', value: 'p', description: 'Nearest to you' },
      { label: 'Hartford', value: 'h' },
      { label: 'The Berkshires', value: 'b' },
    ])
  })

  it("puts the account's own area first with no label", () => {
    expect(areaStepItems(areas, { id: 'b' })).toEqual([
      { label: 'The Berkshires', value: 'b' },
      { label: 'Hartford', value: 'h' },
      { label: 'The Pioneer Valley', value: 'p' },
    ])
  })
})
