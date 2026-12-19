export const TIME_UNKNOWN_HINT = 'Time not confirmed, check with the venue'

/**
 * The time for the list view's narrow column, which fits a clock time and no
 * more. An unconfirmed time is "TBA" there, with the explanation as a hint.
 */
export function compactTimeLabel(
  event: { startTimeUnknown?: boolean | null },
  format: () => string | null
): { text: string; hint: string | undefined } {
  if (event.startTimeUnknown) return { text: 'TBA', hint: TIME_UNKNOWN_HINT }
  return { text: format() || 'TBA', hint: undefined }
}
