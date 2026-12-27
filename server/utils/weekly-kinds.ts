/**
 * Which kinds of event the Wednesday email lists for someone. Music always;
 * with it, the kinds they chose under "What you like", or every kind if they
 * have chosen none. What is left out is counted, so the email can mention it.
 */
import { EVENT_TYPE_LABELS } from '../../shared/utils/eventTypeLabels'

interface Kinded { eventType?: string | null; isMusic?: boolean | null }

export interface KindCount { type: string; count: number }

// One nobody has classified yet might be music, so it stays in the list
const isMusicEvent = (event: Kinded) => event.isMusic === true || (event.isMusic == null && !event.eventType)

export function splitByKind<T extends Kinded>(events: T[], chosen: string[]): { listed: T[]; others: KindCount[] } {
  if (chosen.length === 0) return { listed: events, others: [] }
  const listed: T[] = []
  const counts = new Map<string, number>()
  for (const event of events) {
    if (isMusicEvent(event) || (event.eventType && chosen.includes(event.eventType))) {
      listed.push(event)
    } else {
      const type = event.eventType || 'OTHER'
      counts.set(type, (counts.get(type) ?? 0) + 1)
    }
  }
  const others = [...counts].map(([type, count]) => ({ type, count }))
  // Most first, and the ones with no real name last
  others.sort((a, b) => Number(a.type === 'OTHER') - Number(b.type === 'OTHER') || b.count - a.count || a.type.localeCompare(b.type))
  return { listed, others }
}

/** The line about the kinds left out, and where on the site they are. Days are yyyy-mm-dd. */
export function otherKindsLine(
  others: KindCount[],
  week: { areaSlug: string; from: string; to: string },
): { text: string; path: string } | null {
  if (others.length === 0) return null
  const query = new URLSearchParams({
    regions: week.areaSlug,
    types: others.map(o => o.type).join(','),
    dateStart: week.from,
    dateEnd: week.to,
  })
  const named = others.map(o => `${EVENT_TYPE_LABELS[o.type] ?? 'Other'} (${o.count})`)
  return { text: `Also this week: ${named.join(', ')}.`, path: `/?${query}` }
}
