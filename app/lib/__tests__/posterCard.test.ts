import { describe, expect, it } from 'vitest'
import { dayKey, dayStamp, placeLine, typesetSize } from '../posterCard'

describe('the title size on a card with no poster', () => {
  it('is large for a short title of short words', () => {
    expect(typesetSize('Edward Puffer')).toBe('l')
    expect(typesetSize('Open Mic')).toBe('l')
  })

  it('steps down for a longer title', () => {
    expect(typesetSize('An Evening of Chamber Music')).toBe('m')
  })

  it('steps down when one word is too long for the large size', () => {
    expect(typesetSize('Shakespearean')).toBe('m')
    expect(typesetSize('The Retromatics')).toBe('m')
  })

  it('allows for capitals being wider', () => {
    expect(typesetSize('SHAKEDOWN')).toBe('m')
    expect(typesetSize('Shakedown')).toBe('l')
    expect(typesetSize('BONEYARD')).toBe('l')
  })

  it('is small for a long title', () => {
    expect(typesetSize('Bach at New Year\'s: A Joyful Noise with the Berkshire Bach Ensemble')).toBe('s')
  })

  it('is small when one word is very long, however short the title', () => {
    expect(typesetSize('Supercalifragilistic')).toBe('s')
  })
})

describe('the big date above a day\'s events', () => {
  const today = new Date(2026, 11, 25)

  it('gives the number, the weekday and the month', () => {
    expect(dayStamp(new Date(2026, 11, 26), today)).toEqual({
      day: '26', weekday: 'Saturday', month: 'December', full: 'Saturday, December 26',
    })
  })

  it('leaves the year out across the new year, where the month is enough', () => {
    expect(dayStamp(new Date(2027, 0, 29), today).month).toBe('January')
  })

  it('adds the year when the date is most of a year away', () => {
    const stamp = dayStamp(new Date(2027, 11, 4), today)
    expect(stamp.month).toBe('December 2027')
    expect(stamp.full).toBe('Saturday, December 4, 2027')
  })
})

describe('where an event is, in a few words', () => {
  it('is the venue and its town', () => {
    expect(placeLine({ venue: { name: 'Iron Horse', city: 'Northampton' } })).toBe('Iron Horse, Northampton')
  })

  it('is the venue alone when it has no town', () => {
    expect(placeLine({ venue: { name: 'Iron Horse', city: null } })).toBe('Iron Horse')
  })

  it('falls back to the place named on the event', () => {
    expect(placeLine({ venue: null, locationName: 'Town Common', locationCity: 'Amherst' })).toBe('Town Common, Amherst')
  })

  it('is nothing when no place is known', () => {
    expect(placeLine({ venue: null })).toBeNull()
  })
})

describe('the day an event is listed under', () => {
  it('is the day at the venue, whatever the clock on the device or server says', () => {
    // 6 PM Eastern on Dec 26 is already Dec 27 in Berlin, Tokyo and UTC
    expect(dayKey('2026-12-26T23:00:00.000Z', 'America/New_York')).toBe('2026-12-26')
  })

  it('puts a show just after midnight on the new day', () => {
    expect(dayKey('2026-12-27T05:30:00.000Z', 'America/New_York')).toBe('2026-12-27')
  })

  it('follows another area\'s time zone', () => {
    expect(dayKey('2026-12-27T05:30:00.000Z', 'America/Los_Angeles')).toBe('2026-12-26')
  })
})
