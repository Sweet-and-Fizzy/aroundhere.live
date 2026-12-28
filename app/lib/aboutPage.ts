// What the About page says about the areas covered and about the visitor's own
// Wednesday email. Pure; the page only draws it.

export interface CoveredArea {
  name: string
  to: string
  /** What follows the link, so the links read as one sentence */
  after: string
}

/**
 * The areas open to everyone, each a link to its events. The areas list also
 * gives staff those not open yet, which this page never names.
 */
export function coveredAreas(regions: { name: string; slug: string; isPublic: boolean }[] | null | undefined): CoveredArea[] {
  const open = (regions ?? []).filter(r => r.isPublic)
  return open.map((r, i) => ({
    name: r.name,
    to: `/?regions=${encodeURIComponent(r.slug)}`,
    after: i === open.length - 1 ? '' : i === open.length - 2 ? ' and ' : ', ',
  }))
}

export type WeeklyEmailStatus = 'on' | 'off' | 'needs-area' | 'needs-confirming'

/** Whether the Wednesday email reaches this account, or the first thing in its way. */
export function weeklyEmailStatus(account: {
  enableRecommendations: boolean
  areaGetsMail: boolean
  weeklyEmailReaches: boolean
}): WeeklyEmailStatus {
  if (!account.enableRecommendations) return 'off'
  if (!account.areaGetsMail) return 'needs-area'
  return account.weeklyEmailReaches ? 'on' : 'needs-confirming'
}
