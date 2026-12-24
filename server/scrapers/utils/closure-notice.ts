/**
 * Venues post "CLOSED FOR CHRISTMAS DAY" and "Trivia Night CANCELLED" on their
 * calendars. Those are notices, not something to attend.
 *
 * The status word has to sit where a status goes: alone, at the start, at the
 * end, or set off by a dash, colon or bracket. "The Cancelled Podcast Live",
 * "Closed Circuit" and "Behind Closed Doors" are names, and stay events.
 *
 * Due to be retired: the classifier now holds venue notices for review (see
 * classify-events.ts), which keeps the listing and tells the admins, where this
 * drops it silently. Remove this once that has proven itself in production, and
 * give cancelled and postponed shows their own handling first, since the
 * classifier treats those as events.
 */

const OFF = '(?:cancel+ed|postponed)'
const NOT_NEGATED = '(?<!\\bnot )(?<!\\bnever )'
const PLACE = '(?:club|bar|taproom|tap room|tasting room|brewery|restaurant|venue|shop|store|library|gallery|museum|caf[eé]|pub|theat(?:er|re)|box office)'
// What follows "closed" when it is the venue that is closed
const CLOSED_TAIL = '(?:$|\\s*[-–—:|!]|\\s+(?:for|on|today|tonight|thru|through|this|all|to the public|mon|tues|wednes|thurs|fri|satur|sun)(?:day)?\\b(?!s))'

const NOTICE_PATTERNS: RegExp[] = [
  // "CLOSED", "*CLOSED*", "Closed on Labor Day", "We'll be closed Monday", but not "Closed-Captioned"
  new RegExp(`^(?:sorry,? |notice:? )?(?:we(?:'re| are| will be|'ll be) )?closed(?![\\s-]*caption)${CLOSED_TAIL}`, 'i'),
  // "Thanksgiving - CLOSED", "Community Dinner - CLOSED for New Year's Day"
  new RegExp(`[-–—:|]\\s*closed(?![\\s-]*caption)${CLOSED_TAIL}`, 'i'),
  // "Taproom closed for a private event", "Club Closed - Happy Independence Day!"
  new RegExp(`^(?:the |our )?${PLACE}(?: is| will be)? closed${CLOSED_TAIL}`, 'i'),
  // "HOLIDAY CLOSURE"
  /^(?:\w+ )?closure\b/i,
  // "CANCELLED - Rory Block", "(CANCELED) Trivia Night", "POSTPONED (new date tbd) - Old Hat Stringband"
  new RegExp(`^${NOT_NEGATED}${OFF}\\s*(?:$|[-–—:|!)\\]*(])`, 'i'),
  // "SHOW CANCELLED Wild Card Wednesday", "CANCELLATION: Trivia Night"
  new RegExp(`^(?:show|event) ${OFF}\\b|^cancel+ation\\b`, 'i'),
  // "Trivia Night CANCELLED", "Mac & Cheese Mondays (CANCELED)", but not "Dinosaur Jr. (opener cancelled)"
  new RegExp(`${NOT_NEGATED}(?<![(\\[][^)\\]]*[\\p{L}\\p{N}] )\\b${OFF}[^\\p{L}\\p{N}]*$`, 'iu'),
  // "Hilltop Karaoke - POSTPONED TO NYE!", "[POSTPONED TO 4/23/27]". "Postponed from March 3" is the new date.
  new RegExp(`[-–—:|(\\[*]\\s*${OFF}(?:\\s*[)\\]*]|\\s+(?:to|until|till|due)\\b)`, 'i'),
  // "Community Dinner Canceled - Merry Christmas!", "Karaoke CANCELED This Month", "Canceled due to snow"
  new RegExp(`${NOT_NEGATED}\\b${OFF}(?:\\s*[-–—:|!]|\\s+(?:this|tonight|today|due)\\b)`, 'i'),
  // "To be Rescheduled: Helen Hummel Solo". "Rescheduled to/from" is usually the new date, so it stays.
  /\bto be rescheduled\b/i,
]

function normalize(title: string): string {
  return title
    .replace(/&#8217;|&rsquo;|&#39;|&apos;|[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    // Decoration around the title: "*CLOSED*", "CLOSED FOR CHRISTMAS DAY🎄", "(CANCELED) Trivia Night"
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .trim()
}

/** Whether a calendar entry says the venue is closed or an event is off. */
export function isClosureNotice(title: string): boolean {
  const text = normalize(title)
  return NOTICE_PATTERNS.some(pattern => pattern.test(text))
}

/**
 * The event a notice is about: "Trivia Night CANCELLED" is about "Trivia Night".
 * Empty when the notice is about the venue ("CLOSED FOR CHRISTMAS DAY").
 */
export function titleWithoutStatus(title: string): string {
  const text = normalize(title)
  const status = /\b(?:(?:show|event) )?(?:cancel+ed|cancel+ation|postponed|closed|to be rescheduled)\b/i.exec(text)
  if (!status) return text
  const tidy = (part: string) => part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  const before = tidy(text.slice(0, status.index))
  if (before) return before
  // "CANCELLED - Rory Block" names the event after the word. "CLOSED FOR CHRISTMAS DAY" names no event.
  // and "POSTPONED (new date tbd) - Old Hat Stringband" has an aside first.
  if (/^closed$/i.test(status[0])) return ''
  return tidy(text.slice(status.index + status[0].length).replace(/^\s*\([^)]*\)/, ''))
}
