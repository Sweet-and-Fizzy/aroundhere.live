import { TribeEventsScraper, type TribeScraperConfig } from '../platforms/tribe'

/**
 * Brooklyn Music Kitchen, Brooklyn, NY. WordPress with The Events Calendar; events come from
 * the Tribe REST API (see platforms/tribe.ts).
 *
 * Ticket links (DICE, Eventbrite) are in the event text.
 */

export const brooklynMusicKitchenConfig: TribeScraperConfig = {
  id: 'brooklyn-music-kitchen',
  name: 'Brooklyn Music Kitchen',
  venueSlug: 'brooklyn-music-kitchen',
  url: 'https://brooklynmusickitchen.com/calendar/',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // Varies by show and the calendar does not say; the stricter age
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
  siteUrl: 'https://brooklynmusickitchen.com',
}

export class BrooklynMusicKitchenScraper extends TribeEventsScraper {
  constructor() {
    super(brooklynMusicKitchenConfig)
  }
}
