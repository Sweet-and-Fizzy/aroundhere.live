/**
 * Whether a scraped event's date is worth saving, and the date to save.
 *
 * Many venue sites leave the year off ("Jan 15"), so scrapers work it out, and
 * sometimes get it wrong across New Year: in December a January show is given
 * this year, or last week's show still on the calendar is given next year.
 * For those dates a year is added or taken off when the result is close.
 *
 * A source that gives the year with the date (a feed, a calendar's own data)
 * is never corrected: there, a date eleven months away is a real show. It is
 * set by the scraper on each event as `yearGiven`.
 */

export interface DateCheck {
  valid: boolean
  reason?: string
  correctedDate?: Date
}

const MS_PER_DAY = 1000 * 60 * 60 * 24
// Further out than this, a date with its year given is a mistake in the source
const MOST_DAYS_AHEAD = 730

export function checkEventDate(startsAt: Date, now: Date = new Date(), options: { yearGiven?: boolean } = {}): DateCheck {
  if (Number.isNaN(startsAt.getTime())) return { valid: false, reason: 'invalid date' }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const eventDate = new Date(startsAt.getFullYear(), startsAt.getMonth(), startsAt.getDate())
  const daysFromNow = (eventDate.getTime() - today.getTime()) / MS_PER_DAY

  if (options.yearGiven) {
    if (daysFromNow < 0) return { valid: false, reason: 'past event' }
    if (daysFromNow > MOST_DAYS_AHEAD) return { valid: false, reason: 'too far in future (>2 years)' }
    return { valid: true }
  }

  // The event month is 1 to 3 months after this one, wrapping the year: in
  // December, January to March
  const isMonthSlightlyAhead = () => {
    const monthsAhead = (startsAt.getMonth() - now.getMonth() + 12) % 12
    return monthsAhead >= 1 && monthsAhead <= 3
  }

  if (daysFromNow >= 0) {
    // More than about ten months out: perhaps a scraper pushed it to next year
    if (daysFromNow > 300) {
      const correctedDate = new Date(startsAt)
      correctedDate.setFullYear(correctedDate.getFullYear() - 1)
      const correctedDaysFromNow = (correctedDate.getTime() - today.getTime()) / MS_PER_DAY

      // Slightly past is allowed here, since a November event might be just past
      if (correctedDaysFromNow >= -14 && correctedDaysFromNow <= 300) {
        return { valid: true, correctedDate }
      }
      return { valid: false, reason: 'too far in future (>10 months)' }
    }
    return { valid: true }
  }

  const daysInPast = -daysFromNow

  // Recently past (within 2 weeks): a past event, not a year mistake
  if (daysInPast <= 14) {
    return { valid: false, reason: 'past event (recent)' }
  }

  // Only dates that look like a year wrap are moved forward, so a stale listing
  // (a March event still on the calendar in December) is not pushed to next year
  if (isMonthSlightlyAhead()) {
    const correctedDate = new Date(startsAt)
    correctedDate.setFullYear(correctedDate.getFullYear() + 1)
    const correctedDaysFromNow = (correctedDate.getTime() - today.getTime()) / MS_PER_DAY

    if (correctedDaysFromNow >= 0 && correctedDaysFromNow <= 120) {
      return { valid: true, correctedDate }
    }
  }

  return { valid: false, reason: 'past event' }
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/**
 * A typed date as 2027-01-08, with the year worked out from the weekday when it
 * is not given. Undefined when the weekday and the date do not agree, since
 * either could be the mistake.
 */
export function dateByWeekday(weekday: string, monthName: string, day: number, year: number | undefined, now: Date): string | undefined {
  const month = MONTHS.indexOf(monthName.toLowerCase())
  const thisYear = now.getUTCFullYear()
  for (const candidate of year ? [year] : [thisYear - 1, thisYear, thisYear + 1]) {
    const date = new Date(Date.UTC(candidate, month, day))
    const daysAhead = (date.getTime() - now.getTime()) / MS_PER_DAY
    if (month < 0 || date.getUTCDate() !== day || WEEKDAYS[date.getUTCDay()] !== weekday.toLowerCase()) continue
    if (year || (daysAhead > -60 && daysAhead < 300)) return date.toISOString().slice(0, 10)
  }
  return undefined
}
