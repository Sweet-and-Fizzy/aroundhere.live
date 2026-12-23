import { describe, it, expect } from 'vitest'
import { venueListPaging, venueListPagination } from '../venue-list-paging'

describe('how many venues the public venue list returns', () => {
  it('returns every venue when the caller asks for no limit', () => {
    expect(venueListPaging({})).toEqual({ take: undefined, skip: 0 })
  })

  it('honours a limit the caller asks for', () => {
    expect(venueListPaging({ limit: '20', offset: '40' })).toEqual({ take: 20, skip: 40 })
  })

  it('caps a requested limit at 500', () => {
    expect(venueListPaging({ limit: '100000' })).toEqual({ take: 500, skip: 0 })
  })

  it('treats a limit that is not a positive number as no limit', () => {
    expect(venueListPaging({ limit: 'abc' }).take).toBeUndefined()
    expect(venueListPaging({ limit: '0' }).take).toBeUndefined()
    expect(venueListPaging({ limit: '-5' }).take).toBeUndefined()
  })

  it('never skips a negative number of venues', () => {
    expect(venueListPaging({ offset: '-3' }).skip).toBe(0)
    expect(venueListPaging({ offset: 'abc' }).skip).toBe(0)
  })
})

describe('what the venue list says about paging', () => {
  it('reports no more pages when everything was returned', () => {
    expect(venueListPagination({ take: undefined, skip: 0 }, 55)).toEqual({ total: 55, limit: 55, offset: 0, hasMore: false })
  })

  it('reports more pages when a limit left venues out', () => {
    expect(venueListPagination({ take: 20, skip: 20 }, 55)).toEqual({ total: 55, limit: 20, offset: 20, hasMore: true })
  })

  it('reports no more pages on the last page', () => {
    expect(venueListPagination({ take: 20, skip: 40 }, 55).hasMore).toBe(false)
  })
})
