// Finds an event's start time in the text of its page

import * as cheerio from 'cheerio'

export interface ClockTime {
  hours: number
  minutes: number
}

const TIME = String.raw`(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?![\d%])`
const RANGE_END = String.raw`(?:\s*(?:-|–|—|to|until)\s*${TIME})?`
const FROM = '(?:starts?|begins?|opens?)?\\s*(?:at|from|[@:|])?\\s*'

// "Show 8pm", "Showtime: 8pm", "Showtimes: 7:30 PM & 9:30 PM" (the first set)
const SHOW = new RegExp(String.raw`\b(?:show(?:\s*times?)?|music)\s*${FROM}${TIME}${RANGE_END}`, 'i')
const DOORS = new RegExp(String.raw`\bdoors?\s*${FROM}${TIME}${RANGE_END}`, 'i')
const IN_A_SENTENCE = new RegExp(String.raw`\b(?:at|from)\s+${TIME}${RANGE_END}`, 'i')
const BAR_HOURS = /\b(bar|kitchen|box office)\b/i

function toClockTime(match: RegExpMatchArray | null): ClockTime | null {
  if (!match) return null
  const [, hourText, minuteText, ownMeridiem, endHourText, endMinuteText, endMeridiem] = match
  const hour = Number(hourText)
  const minutes = Number(minuteText ?? 0)
  if (hour < 1 || hour > 12 || minutes > 59) return null

  // A bare number could be a price, an age or a count
  if (!minuteText && !ownMeridiem && !endMinuteText && !endMeridiem) return null

  // "7-10pm" starts in the evening, "11-1pm" in the morning
  let meridiem = (ownMeridiem ?? endMeridiem ?? 'pm').toLowerCase()
  if (!ownMeridiem && endMeridiem && hour % 12 > Number(endHourText) % 12) {
    meridiem = meridiem === 'pm' ? 'am' : 'pm'
  }
  return { hours: (hour % 12) + (meridiem === 'pm' ? 12 : 0), minutes }
}

/**
 * The start time given in a page's lines of text: a labeled show time if there is
 * one, then a time in a sentence ("Pub Sing from 3-5pm"), then the door time.
 */
export function findStartTime(lines: string[]): ClockTime | null {
  // One space at a time: a long run of them is slow to match
  const eventLines = lines.map(line => line.replace(/\s+/g, ' ')).filter(line => !BAR_HOURS.test(line))
  for (const pattern of [SHOW, IN_A_SENTENCE, DOORS]) {
    for (const line of eventLines) {
      // "Doors at 6pm" is not a start time until nothing better turns up
      if (pattern === IN_A_SENTENCE && DOORS.test(line)) continue
      const time = toClockTime(line.match(pattern))
      if (time) return time
    }
  }
  return null
}

/** A page's own text, one line per block or <br>, without menus, forms or galleries. */
export function pageLines(html: string): string[] {
  try {
    return readLines(html)
  } catch {
    // Markup nested too deep to read: one listing should not fail the venue
    return html.split(/<[^>]*>/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
  }
}

function readLines(html: string): string[] {
  const $ = cheerio.load(html)
  $('style, script, form, header, footer, nav, .wonderplugingridgallery').remove()
  $('br').replaceWith('\n')
  $('p, div, h1, h2, h3, h4, h5, h6, li').append('\n')
  return $('body')
    .text()
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}
