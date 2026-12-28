import { describe, expect, it, vi } from 'vitest'
import { cityScrapers, switchedOffScrapers } from '../city-scrapers'
import { scraperSource } from '../scraper-source'

describe('the city scrapers', () => {
  const configs = cityScrapers.map(scraper => scraper.config)

  it('are switched off in Boston and New York until each has been tried by hand', () => {
    const connecticut = ['infinity-hartford', 'infinity-norfolk', 'toads-place', 'college-street-music-hall', 'best-video', 'yale-school-of-music', 'milford-arts-council', 'the-webster', 'black-eyed-sallys', 'arch-street-tavern', 'new-park-brewing', 'sea-tea-comedy-theater', 'hungry-tiger', 'elicit-manchester']
    expect(configs.filter(config => config.enabled).map(config => config.id)).toEqual(connecticut)
  })

  it('are known as switched off, so the health check does not call them stale', () => {
    expect(switchedOffScrapers().has('royale')).toBe(true)
    expect(switchedOffScrapers().has('iron-horse')).toBe(false)
  })

  it('each have an address and an id of their own', () => {
    expect(new Set(configs.map(config => config.venueSlug)).size).toBe(configs.length)
    expect(new Set(configs.map(config => config.id)).size).toBe(configs.length)
  })
})

describe('the source a run by hand saves under', () => {
  const venue = { id: 'v1', name: 'Royale', slug: 'royale' }
  const config = cityScrapers.find(scraper => scraper.config.id === 'royale')!.config
  const database = (byId: unknown, byName: unknown = null) => ({
    source: {
      findUnique: vi.fn().mockResolvedValue(byId),
      findFirst: vi.fn().mockResolvedValue(byName),
      create: vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'new', ...data })),
    },
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const source = (db: ReturnType<typeof database>) => scraperSource(db as any, config, venue)

  it('is the one the nightly run uses', async () => {
    const db = database({ id: 'nightly' }, { id: 'something else with Royale in its name' })
    expect(await source(db)).toEqual({ id: 'nightly' })
    expect(db.source.findUnique).toHaveBeenCalledWith({ where: { slug: 'royale' } })
  })

  it('is an older one made by hand when the nightly run has none', async () => {
    const db = database(null, { id: 'older' })
    expect(await source(db)).toEqual({ id: 'older' })
    expect(db.source.findFirst.mock.calls[0]![0].where).toEqual({ type: 'SCRAPER', slug: 'royale-hardcoded' })
  })

  it('is made under the name the nightly run will look for, or its events would be listed twice', async () => {
    const db = database(null)
    expect(await source(db)).toMatchObject({ slug: 'royale', name: 'Royale', type: 'SCRAPER' })
  })
})
