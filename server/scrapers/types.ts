// The database's AgeRestriction values, in order. A test checks them against the schema.
export const AGE_RESTRICTIONS = ['ALL_AGES', 'SIXTEEN_PLUS', 'EIGHTEEN_PLUS', 'TWENTY_ONE_PLUS'] as const
export type AgeRestriction = (typeof AGE_RESTRICTIONS)[number]

// Scraper types and interfaces

export interface ScrapedEvent {
  title: string
  description?: string // Can be plain text or HTML - processDescriptions() handles both
  // The show's own page was not read this time: a saved description stays
  detailsUnread?: boolean
  startsAt: Date
  // The source gives a date but no time, so startsAt holds a guess. A saved time is
  // kept, and a new event is listed without one. Build sourceEventId from the date.
  startTimeUnknown?: boolean
  // The date is the venue's own, not one read from a UTC time, so a saved event on
  // another day has moved even when no time is given
  dateIsLocal?: true
  endsAt?: Date
  doorsAt?: Date
  coverCharge?: string
  ageRestriction?: AgeRestriction
  ticketUrl?: string
  sourceUrl: string
  sourceEventId?: string
  artists?: ScrapedArtist[]
  imageUrl?: string
  genres?: string[] // Genre/category tags from the source
  // The source's own date for this event includes the year (a feed, a
  // calendar's data), so it is saved as given. Set it per event, from the text
  // the date was read from: when a source sometimes leaves the year off, those
  // events must leave it unset, so the save step can correct New Year mistakes.
  yearGiven?: boolean
}

export interface ScrapedArtist {
  name: string
  genres?: string[]
  isHeadliner?: boolean
}

export type SourceCategory = 'VENUE' | 'TICKETING' | 'PROMOTER' | 'ARTIST' | 'AGGREGATOR' | 'SOCIAL' | 'OTHER'

export interface ScraperConfig {
  id: string
  name: string
  venueSlug: string
  url: string
  enabled: boolean
  schedule?: string // cron expression
  category: SourceCategory // For dedup priority
  priority: number // Lower = higher priority (venue=10, ticketing=20, artist=30)
  timezone: string // IANA timezone (e.g., 'America/New_York')
  defaultAgeRestriction?: AgeRestriction // Venue default
}

export interface ScraperResult {
  success: boolean
  events: ScrapedEvent[]
  errors: string[]
  // Listings that are there but could not be read, by page address or by
  // sourceEventId; their saved events are not canceled
  failedUrls?: string[]
  // Start of the last event a cut-off list gave. Saved events from then on are not canceled
  listedThrough?: Date
  scrapedAt: Date
  duration: number
}

export interface BaseScraper {
  config: ScraperConfig
  scrape(): Promise<ScraperResult>
}
