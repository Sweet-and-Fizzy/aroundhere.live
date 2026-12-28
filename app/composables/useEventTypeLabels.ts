/**
 * Composable to provide event type label mapping
 * Maps event type slugs to friendly display names
 */

import { EVENT_TYPE_LABELS } from '~~/shared/utils/eventTypeLabels'

// Event types a user can favorite. Must match the EventType enum (minus PRIVATE
// and OTHER); EVENT_TYPE_LABELS also holds filter groups and unused labels that
// the favorites API rejects.
export const SELECTABLE_EVENT_TYPES = [
  'MUSIC', 'DJ', 'OPEN_MIC', 'COMEDY', 'THEATER', 'GAMES', 'KARAOKE',
  'FILM', 'SPOKEN_WORD', 'DANCE', 'MARKET', 'WORKSHOP', 'PARTY', 'FITNESS', 'DRAG',
] as const

export function useEventTypeLabels() {
  /**
   * Get the friendly display name for an event type slug
   * Falls back to capitalized slug if no mapping exists
   */
  function getEventTypeLabel(typeSlug: string | null | undefined): string | null {
    if (!typeSlug) return null
    return EVENT_TYPE_LABELS[typeSlug] || typeSlug.charAt(0) + typeSlug.slice(1).toLowerCase()
  }

  return {
    eventTypeLabels: EVENT_TYPE_LABELS,
    getEventTypeLabel,
  }
}
