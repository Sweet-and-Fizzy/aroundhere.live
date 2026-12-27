interface KindFilters { eventTypes?: string[]; eventType?: string; musicOnly?: boolean; nonMusicOnly?: boolean }

/**
 * Whether an event is of a kind the filters ask for, by the same order of
 * precedence as the events list: named kinds first, then music or not.
 */
export function isKindAskedFor(filters: KindFilters, event: { eventType: string | null; isMusic?: boolean | null }): boolean {
  if (filters.eventTypes?.length) return !!event.eventType && filters.eventTypes.includes(event.eventType)
  if (filters.eventType) return event.eventType === filters.eventType
  if (filters.nonMusicOnly) return event.isMusic === false
  if (filters.musicOnly) return event.isMusic === true
  return true
}
