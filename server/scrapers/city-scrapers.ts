import type { BaseScraper } from './types'
import { RoadrunnerScraper } from './venues/roadrunner'
import { RoyaleScraper } from './venues/royale'
import { TheSinclairScraper } from './venues/the-sinclair'
import { TheRockwellScraper } from './venues/the-rockwell'
import { MrDooleysScraper } from './venues/mr-dooleys'
import { GreenDragonTavernScraper } from './venues/green-dragon-tavern'
import { BrooklynSteelScraper } from './venues/brooklyn-steel'
import { RacketScraper } from './venues/racket'
import { Terminal5Scraper } from './venues/terminal-5'
import { WebsterHallScraper } from './venues/webster-hall'
import { BrooklynMusicKitchenScraper } from './venues/brooklyn-music-kitchen'
import { PangeaScraper } from './venues/pangea'
import { ZincBarScraper } from './venues/zinc-bar'

/**
 * Venues in cities still being built. One list for the nightly run, the runner
 * and the admin's run by hand, so a venue added here is in all three.
 */
export const cityScrapers: BaseScraper[] = [
  // Boston
  new RoadrunnerScraper(),
  new RoyaleScraper(),
  new TheSinclairScraper(),
  new TheRockwellScraper(),
  new MrDooleysScraper(),
  new GreenDragonTavernScraper(),
  // New York
  new BrooklynSteelScraper(),
  new RacketScraper(),
  new Terminal5Scraper(),
  new WebsterHallScraper(),
  new BrooklynMusicKitchenScraper(),
  new PangeaScraper(),
  new ZincBarScraper(),
]

/** Ids of the ones not on yet. A run by hand gives one a record, but no nightly run follows. */
export function switchedOffScrapers(): Set<string> {
  return new Set(cityScrapers.filter(scraper => !scraper.config.enabled).map(scraper => scraper.config.id))
}
