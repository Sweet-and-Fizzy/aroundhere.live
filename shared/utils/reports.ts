// What a visitor can report about an event or a venue, in the words they
// choose from, and the reading of a report sent to the site. The values are
// stored, so a value is never renamed; its label may be.

export type ReportKind = 'event' | 'venue'

export interface ReportReason {
  value: string
  label: string
}

export const EVENT_REPORT_REASONS: readonly ReportReason[] = [
  { value: 'WRONG_DATE', label: 'Wrong date or time' },
  { value: 'WRONG_VENUE', label: 'Wrong venue' },
  { value: 'CANCELLED', label: 'The event is cancelled' },
  { value: 'DUPLICATE', label: 'Listed twice' },
  { value: 'SPAM', label: 'Spam or not a real event' },
  { value: 'OTHER', label: 'Something else' },
]

export const VENUE_REPORT_REASONS: readonly ReportReason[] = [
  { value: 'WRONG_ADDRESS', label: 'Wrong address or map pin' },
  { value: 'WRONG_CONTACT', label: 'Wrong website, phone or email' },
  { value: 'EVENTS_WRONG', label: 'Events missing or wrong' },
  { value: 'CLOSED', label: 'Closed for good' },
  { value: 'OTHER', label: 'Something else' },
]

export function reportReasons(kind: ReportKind): readonly ReportReason[] {
  return kind === 'venue' ? VENUE_REPORT_REASONS : EVENT_REPORT_REASONS
}

/** The words for a stored reason, or the value itself if it is unknown */
export function reportReasonLabel(kind: ReportKind, value: string): string {
  return reportReasons(kind).find(r => r.value === value)?.label ?? value
}

export const REPORT_MESSAGE_LIMIT = 1000

/**
 * A report as sent: one of the kind's reasons, and the details trimmed and
 * cut to length, none when blank. Nothing when the reason is not one of them.
 */
export function readReport(body: unknown, kind: ReportKind): { reason: string, message: string | null } | null {
  if (!body || typeof body !== 'object') return null
  const { reason, message } = body as Record<string, unknown>
  if (typeof reason !== 'string' || !reportReasons(kind).some(r => r.value === reason)) return null
  const details = typeof message === 'string' ? message.trim().slice(0, REPORT_MESSAGE_LIMIT) : ''
  return { reason, message: details || null }
}
