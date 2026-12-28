import { DiceVenueScraper, type DiceScraperConfig } from '../platforms/dice'

/**
 * The Sultan Room, Brooklyn, NY. Tickets through DICE; see platforms/dice.ts.
 */

export const theSultanRoomConfig: DiceScraperConfig = {
  id: 'the-sultan-room',
  name: 'The Sultan Room',
  venueSlug: 'the-sultan-room',
  url: 'https://dice.fm/venue/the-sultan-room-e27w',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The calendar does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

export class TheSultanRoomScraper extends DiceVenueScraper {
  constructor() {
    super(theSultanRoomConfig)
  }
}
