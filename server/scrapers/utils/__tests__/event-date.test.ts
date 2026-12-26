import { describe, expect, it } from 'vitest'
import { checkEventDate } from '../event-date'

// Christmas Day, when January dates without a year are the hard case
const now = new Date('2026-12-25T15:00:00')
const at = (iso: string) => new Date(`${iso}T20:00:00`)
// The local calendar day, as the check reads it
const day = (d: Date | undefined) => d && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

describe('a date whose year the scraper worked out itself', () => {
  it('passes a date in the coming months unchanged', () => {
    expect(checkEventDate(at('2027-01-15'), now)).toEqual({ valid: true })
  })

  it('moves a date pushed a year too far back by a year', () => {
    // "already passed this year, so next year" made last week's show next year's
    const result = checkEventDate(at('2027-12-20'), now)
    expect(result.valid).toBe(true)
    expect(day(result.correctedDate)).toBe('2026-12-20')
  })

  it('moves a January date given this year forward a year', () => {
    const result = checkEventDate(at('2026-01-15'), now)
    expect(result.valid).toBe(true)
    expect(day(result.correctedDate)).toBe('2027-01-15')
  })

  it('drops a show from last week', () => {
    expect(checkEventDate(at('2026-12-20'), now).valid).toBe(false)
  })

  it('drops an old listing left on a calendar rather than moving it to next year', () => {
    expect(checkEventDate(at('2026-07-10'), now).valid).toBe(false)
  })
})

describe('a date the source gave with its year', () => {
  it('keeps a show eleven months away on its own date', () => {
    expect(checkEventDate(at('2027-12-04'), now, { yearGiven: true })).toEqual({ valid: true })
  })

  it('keeps a show more than a year away', () => {
    expect(checkEventDate(at('2028-03-01'), now, { yearGiven: true })).toEqual({ valid: true })
  })

  it('drops a date more than two years away as a mistake in the source', () => {
    expect(checkEventDate(at('2029-03-01'), now, { yearGiven: true }).valid).toBe(false)
  })

  it('never moves a past date forward', () => {
    expect(checkEventDate(at('2026-01-15'), now, { yearGiven: true }).valid).toBe(false)
    expect(checkEventDate(at('2026-12-20'), now, { yearGiven: true }).valid).toBe(false)
  })

  it('drops a date that could not be read', () => {
    expect(checkEventDate(new Date('nope'), now, { yearGiven: true }).valid).toBe(false)
    expect(checkEventDate(new Date('nope'), now).valid).toBe(false)
  })

  it('passes today', () => {
    expect(checkEventDate(at('2026-12-25'), now, { yearGiven: true })).toEqual({ valid: true })
  })
})
