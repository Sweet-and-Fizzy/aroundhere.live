import { DiceVenueScraper, type DiceScraperConfig } from '../platforms/dice'

/**
 * Gold Sounds, Brooklyn, NY. Tickets through DICE; see platforms/dice.ts.
 */

export const goldSoundsConfig: DiceScraperConfig = {
  id: 'gold-sounds',
  name: 'Gold Sounds',
  venueSlug: 'gold-sounds',
  url: 'https://dice.fm/venue/gold-sounds-y3qr',
  // Off until its area and venue have been added and a first run by hand looks right
  enabled: false,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
  // The calendar does not say; a bar, so 21+ until told otherwise
  defaultAgeRestriction: 'TWENTY_ONE_PLUS',
}

export class GoldSoundsScraper extends DiceVenueScraper {
  constructor() {
    super(goldSoundsConfig)
  }
}
