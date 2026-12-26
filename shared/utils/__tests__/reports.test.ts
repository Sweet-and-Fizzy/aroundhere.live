import { describe, it, expect } from 'vitest'
import { EVENT_REPORT_REASONS, VENUE_REPORT_REASONS, readReport } from '../reports'

describe('the reasons a visitor can give', () => {
  it('for a venue are the five agreed', () => {
    expect(VENUE_REPORT_REASONS.map(r => r.label)).toEqual([
      'Wrong address or map pin',
      'Wrong website, phone or email',
      'Events missing or wrong',
      'Closed for good',
      'Something else',
    ])
  })

  it('for an event keep the values already stored', () => {
    expect(EVENT_REPORT_REASONS.map(r => r.value)).toEqual(['WRONG_DATE', 'WRONG_VENUE', 'CANCELLED', 'DUPLICATE', 'SPAM', 'OTHER'])
  })
})

describe('reading a report sent to the site', () => {
  it('takes a known reason and the details', () => {
    expect(readReport({ reason: 'CLOSED', message: '  Shut in May.  ' }, 'venue')).toEqual({ reason: 'CLOSED', message: 'Shut in May.' })
  })

  it('refuses a reason from the other kind of report', () => {
    expect(readReport({ reason: 'WRONG_DATE' }, 'venue')).toBeNull()
    expect(readReport({ reason: 'CLOSED' }, 'event')).toBeNull()
  })

  it('refuses a missing or made-up reason, or no body at all', () => {
    expect(readReport({}, 'venue')).toBeNull()
    expect(readReport({ reason: 'toString' }, 'venue')).toBeNull()
    expect(readReport(null, 'event')).toBeNull()
    expect(readReport('CLOSED', 'venue')).toBeNull()
  })

  it('keeps no details when they are blank or not text', () => {
    expect(readReport({ reason: 'OTHER', message: '   ' }, 'venue')!.message).toBeNull()
    expect(readReport({ reason: 'OTHER', message: { a: 1 } }, 'venue')!.message).toBeNull()
    expect(readReport({ reason: 'OTHER' }, 'event')!.message).toBeNull()
  })

  it('keeps at most 1,000 characters of details', () => {
    expect(readReport({ reason: 'OTHER', message: 'x'.repeat(5000) }, 'venue')!.message).toHaveLength(1000)
  })
})
