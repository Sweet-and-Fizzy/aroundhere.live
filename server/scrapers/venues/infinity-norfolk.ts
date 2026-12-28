import { InfinityHallScraper, INFINITY_LIST_URL, type InfinityScraperConfig } from '../platforms/infinity-hall'

/** Infinity Music Hall Norfolk, CT. See platforms/infinity-hall.ts. */
export const infinityNorfolkConfig: InfinityScraperConfig = {
  id: 'infinity-norfolk',
  name: 'Infinity Music Hall Norfolk',
  venueSlug: 'infinity-music-hall-norfolk',
  url: INFINITY_LIST_URL,
  hall: 'norfolk',
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class InfinityNorfolkScraper extends InfinityHallScraper {
  constructor() {
    super(infinityNorfolkConfig)
  }
}
