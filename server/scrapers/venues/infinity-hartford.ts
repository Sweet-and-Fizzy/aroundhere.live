import { InfinityHallScraper, INFINITY_LIST_URL, type InfinityScraperConfig } from '../platforms/infinity-hall'

/** Infinity Music Hall Hartford, CT. See platforms/infinity-hall.ts. */
export const infinityHartfordConfig: InfinityScraperConfig = {
  id: 'infinity-hartford',
  name: 'Infinity Music Hall Hartford',
  venueSlug: 'infinity-music-hall-connecticut',
  url: INFINITY_LIST_URL,
  hall: 'hartford',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class InfinityHartfordScraper extends InfinityHallScraper {
  constructor() {
    super(infinityHartfordConfig)
  }
}
