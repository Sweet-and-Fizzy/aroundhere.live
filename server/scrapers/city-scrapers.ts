import type { BaseScraper } from './types'
import { RoadrunnerScraper } from './venues/roadrunner'
import { RoyaleScraper } from './venues/royale'
import { TheSinclairScraper } from './venues/the-sinclair'
import { TheRockwellScraper } from './venues/the-rockwell'
import { BrooklynSteelScraper } from './venues/brooklyn-steel'
import { RacketScraper } from './venues/racket'
import { Terminal5Scraper } from './venues/terminal-5'
import { WebsterHallScraper } from './venues/webster-hall'
import { BrooklynMusicKitchenScraper } from './venues/brooklyn-music-kitchen'
import { PangeaScraper } from './venues/pangea'
import { ZincBarScraper } from './venues/zinc-bar'
import { TheLilypadScraper } from './venues/the-lilypad'
import { LousScraper } from './venues/lous'
import { SatelliteScraper } from './venues/satellite'
import { BarBayeuxScraper } from './venues/bar-bayeux'
import { WondervilleScraper } from './venues/wonderville'
import { IbeamBrooklynScraper } from './venues/ibeam-brooklyn'
import { TheJazzGalleryScraper } from './venues/the-jazz-gallery'
import { TheEarInnScraper } from './venues/the-ear-inn'
import { UnionPoolScraper } from './venues/union-pool'
import { SleepwalkScraper } from './venues/sleepwalk'
import { TheSultanRoomScraper } from './venues/the-sultan-room'
import { GoldSoundsScraper } from './venues/gold-sounds'
import { JalopyTheatreScraper } from './venues/jalopy-theatre'
import { BarbesScraper } from './venues/barbes'
import { CloseUpScraper } from './venues/close-up'
import { LunaticoScraper } from './venues/lunatico'
import { ShrineScraper } from './venues/shrine'
import { OrnithologyScraper } from './venues/ornithology'
import { ThePloughAndStarsScraper } from './venues/the-plough-and-stars'
import { CrystalBallroomScraper } from './venues/crystal-ballroom'
import { ClubPassimScraper } from './venues/club-passim'
import { TheMadMonkfishScraper } from './venues/the-mad-monkfish'
import { TheBurrenScraper } from './venues/the-burren'
import { SallyObriensScraper } from './venues/sally-obriens'
import { SoniaScraper } from './venues/sonia'
import { MiddleEastScraper } from './venues/middle-east'
import { ObriensPubScraper } from './venues/obriens-pub'
import { ArtsAtTheArmoryScraper } from './venues/arts-at-the-armory'
import { TDGardenScraper } from './venues/td-garden'
import { LizardLoungeScraper } from './venues/lizard-lounge'
import { MidwayCafeScraper } from './venues/midway-cafe'
import { SquareRootScraper } from './venues/square-root'
import { JordanHallScraper } from './venues/jordan-hall'
import { RedRoomCafe939Scraper } from './venues/red-room-cafe-939'
import { BerkleePerformanceCenterScraper } from './venues/berklee-performance-center'
import { ThePlatformScraper } from './venues/the-platform'
import { InfinityHartfordScraper } from './venues/infinity-hartford'
import { InfinityNorfolkScraper } from './venues/infinity-norfolk'
import { ToadsPlaceScraper } from './venues/toads-place'
import { CollegeStreetMusicHallScraper } from './venues/college-street-music-hall'
import { BestVideoScraper } from './venues/best-video'
import { YaleSchoolOfMusicScraper } from './venues/yale-school-of-music'
import { MilfordArtsCouncilScraper } from './venues/milford-arts-council'
import { TheWebsterScraper } from './venues/the-webster'
import { BlackEyedSallysScraper } from './venues/black-eyed-sallys'
import { ArchStreetTavernScraper } from './venues/arch-street-tavern'
import { NewParkBrewingScraper } from './venues/new-park-brewing'
import { SeaTeaComedyTheaterScraper } from './venues/sea-tea-comedy-theater'
import { HungryTigerScraper } from './venues/hungry-tiger'
import { ElicitManchesterScraper } from './venues/elicit-manchester'

/**
 * Venues in Boston, New York and Connecticut. One list for the nightly run, the runner
 * and the admin's run by hand, so a venue added here is in all three.
 */
export const cityScrapers: BaseScraper[] = [
  // Boston
  new RoadrunnerScraper(),
  new RoyaleScraper(),
  new TheSinclairScraper(),
  new TheRockwellScraper(),
  new TheLilypadScraper(),
  new LousScraper(),
  new SatelliteScraper(),
  new ThePloughAndStarsScraper(),
  new CrystalBallroomScraper(),
  new ClubPassimScraper(),
  new TheMadMonkfishScraper(),
  new TheBurrenScraper(),
  new SallyObriensScraper(),
  new SoniaScraper(),
  new MiddleEastScraper(),
  new ObriensPubScraper(),
  new ArtsAtTheArmoryScraper(),
  new TDGardenScraper(),
  new LizardLoungeScraper(),
  new MidwayCafeScraper(),
  new SquareRootScraper(),
  new JordanHallScraper(),
  new RedRoomCafe939Scraper(),
  new BerkleePerformanceCenterScraper(),
  new ThePlatformScraper(),
  // New York
  new BrooklynSteelScraper(),
  new RacketScraper(),
  new Terminal5Scraper(),
  new WebsterHallScraper(),
  new BrooklynMusicKitchenScraper(),
  new PangeaScraper(),
  new ZincBarScraper(),
  new BarBayeuxScraper(),
  new WondervilleScraper(),
  new IbeamBrooklynScraper(),
  new TheJazzGalleryScraper(),
  new TheEarInnScraper(),
  new UnionPoolScraper(),
  new SleepwalkScraper(),
  new TheSultanRoomScraper(),
  new GoldSoundsScraper(),
  new JalopyTheatreScraper(),
  new BarbesScraper(),
  new CloseUpScraper(),
  new LunaticoScraper(),
  new ShrineScraper(),
  new OrnithologyScraper(),
  // Connecticut
  new InfinityHartfordScraper(),
  new InfinityNorfolkScraper(),
  // New Haven and Hartford
  new ToadsPlaceScraper(),
  new CollegeStreetMusicHallScraper(),
  new BestVideoScraper(),
  new YaleSchoolOfMusicScraper(),
  new MilfordArtsCouncilScraper(),
  new TheWebsterScraper(),
  new BlackEyedSallysScraper(),
  new ArchStreetTavernScraper(),
  new NewParkBrewingScraper(),
  new SeaTeaComedyTheaterScraper(),
  new HungryTigerScraper(),
  new ElicitManchesterScraper(),
]

/** Ids of the ones not on yet. A run by hand gives one a record, but no nightly run follows. */
export function switchedOffScrapers(): Set<string> {
  return new Set(cityScrapers.filter(scraper => !scraper.config.enabled).map(scraper => scraper.config.id))
}
