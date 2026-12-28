/**
 * The list view's narrow columns: the price, as its first amount, and what
 * kind of event it is, in a few words.
 */

const AMOUNT = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?/
const FREE = /\bfree\b/i

/**
 * Price text comes from venues in every form ("$20 Advanced, $25 Day of
 * Show", "$26.69-$32.34", "Purchase tickets"). The column fits one amount.
 * "Free" wins when it comes first, as in "Free, $10 suggested donation".
 */
export function firstPrice(text: string | null | undefined): string | null {
  if (!text) return null
  const amount = AMOUNT.exec(text)
  const free = FREE.exec(text)
  if (free && (!amount || free.index < amount.index)) return 'Free'
  if (!amount) return null
  const cents = amount[2] && amount[2] !== '.00' ? amount[2] : ''
  return `$${amount[1]}${cents}`
}

// Nearly every row would say it, so it tells the reader nothing
const SAYS_NOTHING = 'Live Music'

/**
 * Genres when there are any. Otherwise the kind of event, unless the list is
 * already only that kind, or it is live music.
 */
export function rowWhat(genreLabels: string[], kind: string | null, kindIsFiltered: boolean): string {
  const genres = genreLabels.filter(label => label !== SAYS_NOTHING)
  if (genres.length) return genres.slice(0, 2).join(', ')
  if (!kind || kindIsFiltered || kind === SAYS_NOTHING) return ''
  return kind
}

/**
 * The row's link covers the whole row, so one hover text serves every cell:
 * what may be cut short on screen, in full, and why a time says TBA.
 */
export function rowHoverText(row: { title: string, venue: string | null, town: string | null, timeHint?: string }): string {
  const text = [row.title, row.venue, row.town].filter(Boolean).join(', ')
  return row.timeHint ? `${text}. ${row.timeHint}` : text
}
