import type { ScraperConfig } from '../types'
import { SquarespaceListScraper } from '../platforms/squarespace-list'

/** Best Video, Hamden, CT: a video shop and coffee bar with concerts, films and readings. */
export const bestVideoConfig: ScraperConfig = {
  id: 'best-video',
  name: 'Best Video Film & Cultural Center',
  venueSlug: 'best-video',
  url: 'https://www.bestvideo.com/events',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class BestVideoScraper extends SquarespaceListScraper {
  constructor() {
    super(bestVideoConfig)
  }
}
