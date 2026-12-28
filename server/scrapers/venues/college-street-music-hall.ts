import type { ScraperConfig } from '../types'
import { PremierConcertsScraper } from '../platforms/premier-concerts'

/** College Street Music Hall, New Haven, CT. See platforms/premier-concerts.ts. */
export const collegeStreetMusicHallConfig: ScraperConfig = {
  id: 'college-street-music-hall',
  name: 'College Street Music Hall',
  venueSlug: 'college-street-music-hall',
  url: 'https://collegestreetmusichall.com/',
  // Its venue has to be added first
  enabled: true,
  category: 'VENUE',
  priority: 10,
  timezone: 'America/New_York',
}

export class CollegeStreetMusicHallScraper extends PremierConcertsScraper {
  constructor() {
    super(collegeStreetMusicHallConfig)
  }
}
