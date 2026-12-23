const MAX_VENUE_LIMIT = 500

export interface VenueListPaging {
  /** How many venues to return. Undefined means all of them. */
  take: number | undefined
  skip: number
}

/**
 * Paging for the public venue list. The pages that call it need every venue
 * (location filter, map, venues page), so no limit means all of them; a
 * default cap silently hid venues once there were more than 50.
 */
export function venueListPaging(query: { limit?: unknown; offset?: unknown }): VenueListPaging {
  const limit = parseInt(String(query.limit ?? ''), 10)
  const offset = parseInt(String(query.offset ?? ''), 10)
  return {
    take: limit > 0 ? Math.min(limit, MAX_VENUE_LIMIT) : undefined,
    skip: offset > 0 ? offset : 0,
  }
}

export function venueListPagination(paging: VenueListPaging, total: number) {
  const limit = paging.take ?? total
  return {
    total,
    limit,
    offset: paging.skip,
    hasMore: paging.take !== undefined && paging.skip + paging.take < total,
  }
}
