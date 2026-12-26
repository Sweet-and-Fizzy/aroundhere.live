// Scraper types and interfaces

export interface ScrapedEvent {
  title: string
  description?: string // Can be plain text or HTML - processDescriptions() handles both
  startsAt: Date
  // The source gives a date but no time, so startsAt holds a guess. A saved time is
  // kept, and a new event is listed without one. Build sourceEventId from the date.
  startTimeUnknown?: boolean
  endsAt?: Date
  doorsAt?: Date
  coverCharge?: string
  ageRestriction?: 'ALL_AGES' | 'EIGHTEEN_PLUS' | 'TWENTY_ONE_PLUS'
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
  defaultAgeRestriction?: 'ALL_AGES' | 'EIGHTEEN_PLUS' | 'TWENTY_ONE_PLUS' // Venue default
}

export interface ScraperResult {
  success: boolean
  events: ScrapedEvent[]
  errors: string[]
  // Event pages that were listed but failed to load; their saved events are not canceled
  failedUrls?: string[]
  scrapedAt: Date
  duration: number
}

export interface BaseScraper {
  config: ScraperConfig
  scrape(): Promise<ScraperResult>
}
