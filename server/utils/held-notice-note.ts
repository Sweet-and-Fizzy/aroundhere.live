/**
 * The Slack note about listings held for review. Titles and venue names come
 * from venue websites, so they are escaped and never placed inside a link.
 */

export interface NoticeNoteItem {
  id: string
  title: string
  slug: string
  startsAt: Date
  venueName?: string | null
}

export interface NoticeNoteBlock {
  type: 'section'
  text: { type: 'mrkdwn'; text: string }
}

/** Slack rejects a whole message when one section's text is longer than this. */
export const SLACK_BLOCK_TEXT_LIMIT = 3000
const BLOCK_BUDGET = SLACK_BLOCK_TEXT_LIMIT - 100
const MAX_TITLE = 150
const MAX_VENUE = 80
// Dates in the note read in the site's home timezone
const NOTE_TIMEZONE = 'America/New_York'

// Slack has no way to escape its formatting characters, so each becomes a look-alike
const LOOK_ALIKES: Record<string, string> = { '*': '∗', '_': '＿', '`': 'ˋ', '~': '∼' }

/**
 * Scraped text as plain Slack text: one line, with &, < and > escaped, nothing
 * Slack would format, and nothing it would turn into a link. A dot between two
 * letters or digits becomes a look-alike dot and "://" loses its slashes, so
 * "https://evil.example" and "evil.example" read the same but are not addresses.
 */
export function escapeSlack(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[*_`~]/g, c => LOOK_ALIKES[c]!)
    .replace(/:\/\//g, ':∕∕')
    .replace(/(?<=[\p{L}\p{N}])\.(?=[\p{L}\p{N}])/gu, '․')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** At most `max` characters as a reader counts them, never cutting inside one (an emoji, a flag). */
function shorten(text: string, max: number): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= max) return line
  let kept = ''
  let count = 0
  for (const { segment } of graphemes.segment(line)) {
    // A single character can be many code units long (stacked accents), so bound those too
    if (count >= max - 1 || kept.length + segment.length > max * 4) return `${kept}…`
    kept += segment
    count++
  }
  return kept
}

/** A listing named for a log line: title, venue and id. */
export function describeListing(item: NoticeNoteItem): string {
  return `"${shorten(item.title, MAX_TITLE)}" at ${item.venueName ?? 'unknown venue'} (${item.id})`
}

/**
 * The note as Slack blocks: headline and intro, then one line per listing.
 * Every listing is included; a long list continues in further blocks, each
 * within Slack's limit. `headline` and `intro` are our own text and go in as written.
 */
export function noticeNoteBlocks({ headline, intro, items, siteUrl }: {
  headline: string
  intro: string
  items: NoticeNoteItem[]
  siteUrl: string
}): NoticeNoteBlock[] {
  const day = (date: Date) =>
    date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: NOTE_TIMEZONE })
  const lines = items.map(n =>
    `• ${escapeSlack(shorten(n.title, MAX_TITLE))} at ${escapeSlack(shorten(n.venueName ?? 'unknown venue', MAX_VENUE))}, ${day(n.startsAt)} · <${siteUrl}/events/${encodeURIComponent(n.slug)}|Open>`
  )

  const texts: string[] = []
  let current = `*${headline}*\n\n${intro}\n`
  for (const line of lines) {
    if (current.length + line.length + 1 > BLOCK_BUDGET) {
      texts.push(current)
      current = line
    } else {
      current += `\n${line}`
    }
  }
  texts.push(current)

  return texts.map(text => ({ type: 'section', text: { type: 'mrkdwn', text } }))
}
