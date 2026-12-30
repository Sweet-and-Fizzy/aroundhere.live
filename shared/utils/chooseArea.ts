import { safeRedirectPath } from './safeRedirect'

export const CHOOSE_AREA_PATH = '/choose-area'

// Pages someone with no area can still open: the step itself, the email
// switches and the profile (which has sign out), the old settings address that
// leads to them, the pages for signing in or leaving the mailing list, and the
// pages that explain the site or reach its owner
const OPEN_WITHOUT_AREA = [
  CHOOSE_AREA_PATH,
  '/settings',
  '/account/email',
  '/account/profile',
  '/login',
  '/register',
  '/auth',
  '/forgot-password',
  '/reset-password',
  '/unsubscribe',
  '/privacy',
  '/contact',
  '/how-it-works',
]

// Never a place to land after signing in: the person has just come from there
const SIGN_IN_PAGES = ['/login', '/register', '/auth', '/forgot-password', '/reset-password']

const SITE = 'http://site.invalid'

/** An address on this site, parsed; null for one that is not, or cannot be read. */
function onSite(address: string): URL | null {
  try {
    const url = new URL(address, SITE)
    return url.origin === SITE ? url : null
  } catch {
    return null
  }
}

/**
 * The path of an address in the plainest form it could be read as: dot
 * segments resolved, percent-decoded, path parameters (";x") dropped, in
 * lower case and without a trailing slash. Comparing in this form means a
 * page is recognised however its address is dressed up. Null when the
 * address cannot be read.
 */
function plainPath(address: string): string | null {
  const url = onSite(address)
  if (!url) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  const segments: string[] = []
  for (const raw of decoded.toLowerCase().split(/[/\\]/)) {
    const segment = raw.split(';')[0] ?? ''
    if (segment === '..') segments.pop()
    else if (segment && segment !== '.') segments.push(segment)
  }
  return `/${segments.join('/')}`
}

function isUnder(address: string, base: string): boolean {
  const path = plainPath(address)
  return path !== null && (path === base || path.startsWith(`${base}/`))
}

/**
 * A safe destination, looking through a link to the step for the page it
 * carries, so the step is never the place someone ends up after it. A sign-in
 * page, or an address that cannot be read, becomes the homepage. The address
 * comes back in its normal form, with its query and fragment.
 */
function finalDestination(destination: unknown): string {
  const outer = onSite(safeRedirectPath(destination))
  if (!outer || plainPath(outer.pathname) === null) return '/'
  const target = isUnder(outer.pathname, CHOOSE_AREA_PATH)
    ? onSite(safeRedirectPath(outer.searchParams.get('redirect')))
    : outer
  if (!target || plainPath(target.pathname) === null) return '/'
  if ([CHOOSE_AREA_PATH, ...SIGN_IN_PAGES].some(page => isUnder(target.pathname, page))) return '/'
  // Normalising can itself produce "//host", which a browser reads as another site
  return safeRedirectPath(`${target.pathname}${target.search}${target.hash}`)
}

/** The "Choose your area" step, remembering where the person was heading. */
export function chooseAreaPath(destination: unknown): string {
  const final = finalDestination(destination)
  return final === '/' ? CHOOSE_AREA_PATH : `${CHOOSE_AREA_PATH}?redirect=${encodeURIComponent(final)}`
}

/**
 * Where to go once signed in: by way of the step for an account with no area,
 * otherwise straight to the page the person was heading to.
 */
export function afterSignInPath(destination: unknown, needsArea: boolean): string {
  return needsArea ? chooseAreaPath(destination) : finalDestination(destination)
}

// What an address can say about where the home page list looks
const PLACE_PARAMS = ['area', 'regions', 'cities', 'venues', 'venueIds']

/**
 * Where to go once the step has saved an area: the page the person was
 * heading to, without any area, town or venue its address named. The area
 * just chosen decides where the list looks; an address that still named the
 * old one would put it straight back.
 */
export function afterAreaChosenPath(destination: unknown): string {
  const url = onSite(finalDestination(destination))
  if (!url) return '/'
  for (const name of PLACE_PARAMS) url.searchParams.delete(name)
  return safeRedirectPath(`${url.pathname}${url.search}${url.hash}`)
}

/**
 * Where to send a signed-in person who has no area and is opening `path`, or
 * null when that page stays open to them.
 */
export function needsAreaRedirect(path: string, fullPath: string): string | null {
  if (OPEN_WITHOUT_AREA.some(base => isUnder(path, base))) return null
  return chooseAreaPath(fullPath)
}

/** The gate run before each page: the step to send this visit to, or null. */
export async function areaGateTarget(input: {
  loggedIn: boolean
  path: string
  fullPath: string
  needsArea: () => Promise<boolean>
}): Promise<string | null> {
  if (!input.loggedIn) return null
  const target = needsAreaRedirect(input.path, input.fullPath)
  if (!target) return null
  return (await input.needsArea()) ? target : null
}

/**
 * Whether this account still has to choose its area. Only "has one" is
 * remembered (as the account id), so an area saved anywhere takes effect on
 * the next page. If the check itself fails the person is let through: a
 * broken check must not lock everyone out of the site, and email and picks
 * are held to the account's area on the server whatever the browser does.
 */
export async function resolveNeedsArea(input: {
  userId: string | undefined
  settledFor: string | null
  ask: () => Promise<boolean>
}): Promise<{ needsArea: boolean; settledFor: string | null }> {
  const { userId, settledFor } = input
  if (!userId || settledFor === userId) return { needsArea: false, settledFor }
  try {
    const needsArea = await input.ask()
    return { needsArea, settledFor: needsArea ? settledFor : userId }
  } catch {
    return { needsArea: false, settledFor }
  }
}

/**
 * What the step sends to the preferences endpoint. A new account has the
 * weekly email on by default, and the step shows the box as the account has
 * it. The setting is sent only when the person changed the box, so pressing
 * Save on a page that has sat open cannot undo an unsubscribe made since.
 */
export function areaStepSave(input: {
  areaId: string
  weeklyEmail: boolean
  weeklyEmailAtLoad: boolean
}): { regionId: string; enableRecommendations?: boolean } {
  return input.weeklyEmail === input.weeklyEmailAtLoad
    ? { regionId: input.areaId }
    : { regionId: input.areaId, enableRecommendations: input.weeklyEmail }
}

export interface StepArea {
  id: string
  name: string
  slug: string
  timezone?: string | null
}

export interface AreaPreselection {
  id: string
  label?: string
}

export interface PageArea {
  slug: string
  // Whether this device has really looked at the area, or it is only the site's default
  fromDevice: boolean
}

/**
 * The area this device was showing. `siteSlug` is what the site has as the
 * current area, which is its default on a device that has stored nothing.
 * Saved filters naming one area, or a saved map position, mean the person has
 * really been looking at an area. The raw values are as kept in the browser.
 */
export function deviceArea(input: {
  mapBounds: string | null
  filters: string | null
  siteSlug: string | null
}): PageArea | null {
  const stored = (raw: string | null): Record<string, unknown> | null => {
    try {
      const data: unknown = raw ? JSON.parse(raw) : null
      return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null
    } catch {
      return null
    }
  }
  const regions = stored(input.filters)?.selectedRegions
  if (Array.isArray(regions) && regions.length === 1 && typeof regions[0] === 'string') {
    return { slug: regions[0], fromDevice: true }
  }
  if (!input.siteSlug) return null
  return { slug: input.siteSlug, fromDevice: stored(input.mapBounds) !== null }
}

/**
 * The area the step opens on: the account's own, else the nearest, else the
 * one this device was already showing. It is only a starting point on the
 * form; nothing is saved until the person presses the button. The reason is
 * given only when there is a real one.
 */
export function areaPreselection(input: {
  areas: StepArea[]
  currentId: string | null
  suggestedId: string | null
  pageArea: PageArea | null
}): AreaPreselection | null {
  const listed = (id: string | null) => input.areas.some(area => area.id === id)
  if (input.currentId && listed(input.currentId)) return { id: input.currentId }
  if (input.suggestedId && listed(input.suggestedId)) return { id: input.suggestedId, label: 'Nearest to you' }
  const onPage = input.pageArea ? input.areas.find(area => area.slug === input.pageArea?.slug) : undefined
  if (!onPage) return null
  return input.pageArea?.fromDevice ? { id: onPage.id, label: 'The area you were looking at' } : { id: onPage.id }
}

/**
 * The step's list: the area it opened on first, with why, then the rest in
 * alphabetical order.
 */
export function areaStepItems(
  areas: StepArea[],
  preselection: AreaPreselection | null,
): Array<{ label: string; value: string; description?: string }> {
  const first = (area: StepArea) => area.id === preselection?.id
  return [...areas]
    .sort((a, b) => Number(first(b)) - Number(first(a)) || a.name.localeCompare(b.name))
    .map(area => ({
      label: area.name.charAt(0).toUpperCase() + area.name.slice(1),
      value: area.id,
      ...(first(area) && preselection?.label ? { description: preselection.label } : {}),
    }))
}

const AREAS_WITHOUT_FOLDING = 8
const AREAS_SHOWN_FOLDED = 5

/**
 * A long list of areas opens folded: the first few, led by the pre-selected
 * one, with the rest behind "Show N more areas".
 */
export function areaStepSplit<T>(items: T[], expanded: boolean): { shown: T[]; more: number } {
  if (expanded || items.length <= AREAS_WITHOUT_FOLDING) return { shown: items, more: 0 }
  return { shown: items.slice(0, AREAS_SHOWN_FOLDED), more: items.length - AREAS_SHOWN_FOLDED }
}
