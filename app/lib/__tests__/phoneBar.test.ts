import { CalendarDate } from '@internationalized/date'
import { describe, expect, it } from 'vitest'
import { defaultFilterState, type EventFilterState } from '../eventFilters'
import type { HeadlineNames } from '../headline'
import { barWhat, barWhen, barWhere } from '../phoneBar'

const names: HeadlineNames = {
  region: slug => ({ 'pioneer-valley': 'the Pioneer Valley', 'in-the-greater-new-haven-area': 'the Greater New Haven area' })[slug],
  venue: id => ({ v1: 'The Drake', v2: 'Iron Horse Music Hall' })[id],
  eventType: type => ({ COMEDY: 'Comedy', OPEN_MIC: 'Open Mic', TRIVIA: 'Trivia' })[type],
  genre: slug => ({ jazz: 'Jazz', folk: 'Folk', blues: 'Blues' })[slug],
}

function state(changes: Partial<EventFilterState>): EventFilterState {
  return { ...defaultFilterState(), ...changes }
}

describe('the When cell', () => {
  it('says any day when no dates are chosen', () => {
    expect(barWhen(state({}))).toEqual({ text: 'Any day', set: false, shortened: false })
  })

  it('uses short forms that lose nothing', () => {
    expect(barWhen(state({ datePreset: 'weekend' })).text).toBe('Weekend')
    expect(barWhen(state({ datePreset: 'week' })).text).toBe('7 days')
    expect(barWhen(state({ datePreset: 'month' })).text).toBe('30 days')
    expect(barWhen(state({ datePreset: 'today' }))).toEqual({ text: 'Today', set: true, shortened: false })
  })
})

describe('picked dates in the When cell', () => {
  it('gives a range within one month briefly, and says it shortened it', () => {
    const customDateRange = { start: new CalendarDate(2027, 1, 12), end: new CalendarDate(2027, 1, 30) }
    expect(barWhen(state({ datePreset: 'custom', customDateRange }))).toEqual({ text: 'Jan 12–30', set: true, shortened: true })
  })

  it('names both months when the range crosses one', () => {
    const customDateRange = { start: new CalendarDate(2027, 1, 30), end: new CalendarDate(2027, 2, 2) }
    expect(barWhen(state({ datePreset: 'custom', customDateRange })).text).toBe('Jan 30–Feb 2')
  })

  it('gives one day as it is', () => {
    const day = new CalendarDate(2027, 1, 12)
    expect(barWhen(state({ datePreset: 'custom', customDateRange: { start: day, end: day } }))).toEqual({ text: 'Jan 12', set: true, shortened: false })
  })
})

describe('the Where cell', () => {
  it('names the area shown when nothing is chosen, without "the"', () => {
    expect(barWhere(state({}), names, false, 'pioneer-valley')).toEqual({ text: 'Pioneer Valley', set: false, shortened: false })
  })

  it('names one town or one short venue name', () => {
    expect(barWhere(state({ selectedCities: ['Amherst'] }), names, false, null)).toEqual({ text: 'Amherst', set: true, shortened: false })
    expect(barWhere(state({ selectedVenueIds: ['v1'] }), names, false, null).text).toBe('The Drake')
  })

  it('counts several towns or venues, and says it shortened them', () => {
    expect(barWhere(state({ selectedCities: ['Amherst', 'Northampton', 'Easthampton'] }), names, false, null))
      .toEqual({ text: '3 towns', set: true, shortened: true })
    expect(barWhere(state({ selectedVenueIds: ['v1', 'v2'] }), names, false, null).text).toBe('2 venues')
    expect(barWhere(state({ selectedCities: ['Amherst'], selectedVenueIds: ['v1'] }), names, false, null).text).toBe('2 places')
  })

  it('counts a name too long for the cell', () => {
    expect(barWhere(state({ selectedVenueIds: ['v2'] }), names, false, null)).toEqual({ text: '1 venue', set: true, shortened: true })
    expect(barWhere(state({ selectedRegions: ['in-the-greater-new-haven-area'] }), names, false, null).text).toBe('1 area')
  })

  it('does not mark one area as chosen, since that is where the visitor is', () => {
    expect(barWhere(state({ selectedRegions: ['pioneer-valley'] }), names, false, null)).toEqual({ text: 'Pioneer Valley', set: false, shortened: false })
  })

  it('says the map area when the map narrows the list', () => {
    expect(barWhere(state({ selectedCities: ['Amherst'] }), names, true, null)).toEqual({ text: 'Map area', set: true, shortened: false })
  })

  it('says every area when there is none to show', () => {
    expect(barWhere(state({}), names, false, null)).toEqual({ text: 'Every area', set: false, shortened: false })
  })
})

describe('the What cell', () => {
  it('says all events when nothing is chosen', () => {
    expect(barWhat(state({}), names)).toEqual({ text: 'All events', set: false, shortened: false })
  })

  it('names one kind or one genre', () => {
    expect(barWhat(state({ selectedEventTypes: ['COMEDY'] }), names).text).toBe('Comedy')
    expect(barWhat(state({ selectedEventTypes: ['ALL_MUSIC'] }), names).text).toBe('Music')
    expect(barWhat(state({ selectedGenres: ['jazz'] }), names)).toEqual({ text: 'Jazz', set: true, shortened: false })
  })

  it('counts several, and says it shortened them', () => {
    expect(barWhat(state({ selectedEventTypes: ['COMEDY', 'TRIVIA', 'OPEN_MIC', 'ALL_MUSIC'] }), names))
      .toEqual({ text: '4 kinds', set: true, shortened: true })
    expect(barWhat(state({ selectedGenres: ['jazz', 'folk'] }), names).text).toBe('2 genres')
    expect(barWhat(state({ selectedEventTypes: ['COMEDY'], selectedGenres: ['jazz', 'folk'] }), names).text).toBe('3 chosen')
  })

  it('treats both groups together as everything', () => {
    expect(barWhat(state({ selectedEventTypes: ['ALL_MUSIC', 'OTHER_EVENTS'] }), names).text).toBe('All events')
  })
})
