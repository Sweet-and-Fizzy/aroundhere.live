import { describe, it, expect } from 'vitest'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import { detectSuspiciousDuplicates, saveScrapedEvents } from '../save-events'
import type { ScrapedEvent } from '../types'

interface Row {
  id: string
  venueId: string
  sourceId: string | null
  sourceEventId: string | null
  sourceUrl?: string
  title: string
  slug: string
  startsAt: Date
  createdAt: Date
  endsAt?: Date | null
  doorsAt?: Date | null
  startTimeUnknown?: boolean
  isCancelled: boolean
  source: { priority: number } | null
}

const VENUE = { id: 'venue-1', regionId: 'region-1' }
const SOURCE = { id: 'source-1', priority: 10 }

// Two weeks out, so date validation never filters or corrects these
const at = (hour: number, minute = 0) => {
  const date = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
  date.setHours(hour, minute, 0, 0)
  return date
}

const listing = (title: string, startsAt: Date, endsAt?: Date): ScrapedEvent => ({
  title,
  startsAt,
  endsAt,
  sourceUrl: 'https://example.com/calendar',
})

interface FindManyWhere {
  venueId: string
  sourceId?: string
  id?: { not: string }
  createdAt?: { gte?: Date; lt?: Date }
  startsAt?: { gte?: Date; lte?: Date }
  isCancelled?: boolean
  sourceEventId?: { notIn?: string[] }
}

// Minimal in-memory events table: just the queries the save path makes
function createDb(initial: Partial<Row>[] = []) {
  const rows: Row[] = initial.map((row, i) => ({
    id: `seed-${i}`,
    venueId: VENUE.id,
    sourceId: SOURCE.id,
    sourceEventId: null,
    title: '',
    slug: `seed-${i}`,
    createdAt: new Date(0),
    startsAt: at(12),
    isCancelled: false,
    source: { priority: 10 },
    ...row,
  }))

  const prisma = {
    event: {
      findFirst: async ({ where }: { where: Partial<Row> }) =>
        rows.find(r => Object.entries(where).every(([key, value]) => r[key as keyof Row] === value)) ??
        null,
      findUnique: async ({ where }: { where: { id: string } }) =>
        rows.find(r => r.id === where.id) ?? null,
      findMany: async ({ where }: { where: FindManyWhere }) =>
        rows.filter(
          r =>
            r.venueId === where.venueId &&
            (!where.sourceId || r.sourceId === where.sourceId) &&
            r.id !== where.id?.not &&
            (!where.createdAt?.gte || r.createdAt >= where.createdAt.gte) &&
            (!where.createdAt?.lt || r.createdAt < where.createdAt.lt) &&
            (!where.startsAt?.gte || r.startsAt >= where.startsAt.gte) &&
            (!where.startsAt?.lte || r.startsAt <= where.startsAt.lte) &&
            (where.isCancelled === undefined || r.isCancelled === where.isCancelled) &&
            !where.sourceEventId?.notIn?.includes(r.sourceEventId ?? '')
        ),
      create: async ({ data }: { data: Omit<Row, 'id'> }) => {
        const row = { ...data, id: `new-${rows.length}`, createdAt: new Date(), isCancelled: false, source: SOURCE }
        rows.push(row)
        return row
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const defined = Object.entries(data).filter(([, value]) => value !== undefined)
        return Object.assign(rows.find(r => r.id === where.id)!, Object.fromEntries(defined))
      },
      updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: Partial<Row> }) => {
        rows.filter(r => where.id.in.includes(r.id)).forEach(r => Object.assign(r, data))
      },
    },
    eventSource: { upsert: async () => ({}), create: async () => ({}) },
    artist: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async () => ({ id: 'artist-1', name: 'Artist' }),
    },
    eventArtist: { upsert: async () => ({}) },
  }

  return {
    save: (events: ScrapedEvent[], failedUrls?: string[], listedThrough?: Date) =>
      saveScrapedEvents(prisma as never, events, VENUE, SOURCE, undefined, failedUrls, listedThrough),
    listed: () =>
      rows
        .filter(r => !r.isCancelled)
        .map(r => [r.title, r.startsAt.getTime()] as const)
        .sort((a, b) => a[1] - b[1]),
    rows,
    suspicious: (runStart: Date, scrapedStarts?: ReadonlyMap<string, Date>) =>
      detectSuspiciousDuplicates(prisma as never, SOURCE.id, VENUE.id, runStart, scrapedStarts),
  }
}

describe('re-scraping an event whose time changed', () => {
  it('recognizes an evening event moved to the afternoon, whatever the server timezone', async () => {
    // 8 PM and 3 PM Eastern on one day are different days in UTC
    const day = formatInTimeZone(at(17), 'America/New_York', 'yyyy-MM-dd')
    const evening = fromZonedTime(`${day}T20:00:00`, 'America/New_York')
    const afternoon = fromZonedTime(`${day}T15:00:00`, 'America/New_York')
    const db = createDb()
    await db.save([listing('Bluegrass Jam', evening)])
    await db.save([listing('Bluegrass Jam', afternoon)])
    expect(db.rows).toHaveLength(1)
    expect(db.listed()).toEqual([['Bluegrass Jam', afternoon.getTime()]])
  })

  it('saves the corrected start and end times on the first run', async () => {
    const db = createDb()
    await db.save([listing('Family Yoga', at(12))])
    await db.save([listing('Family Yoga', at(15, 30), at(16, 15))])

    expect(db.listed()).toEqual([['Family Yoga', at(15, 30).getTime()]])
    expect(db.rows[0]!.endsAt).toEqual(at(16, 15))
  })

  it('moves the right showing when one of two same-title showings changes time', async () => {
    const db = createDb()
    await db.save([listing('Disney On Ice', at(13)), listing('Disney On Ice', at(17))])
    await db.save([listing('Disney On Ice', at(13)), listing('Disney On Ice', at(18))])

    expect(db.listed()).toEqual([
      ['Disney On Ice', at(13).getTime()],
      ['Disney On Ice', at(18).getTime()],
    ])
  })

  it('keeps the existing time when a lower-priority source disagrees', async () => {
    const db = createDb([
      { title: 'Red Baraat', startsAt: at(20), sourceId: 'venue-site', source: { priority: 1 } },
    ])
    await db.save([listing('Red Baraat', at(19))])

    expect(db.listed()).toEqual([['Red Baraat', at(20).getTime()]])
  })
})

describe('similar titles within one scrape', () => {
  const kids = listing('Rhythm & Groove (ages 6-12)', at(17))
  const adults = listing('Rhythm & Groove ALL LEVELS', at(18))
  const both = [
    ['Rhythm & Groove (ages)', at(17).getTime()],
    ['Rhythm & Groove ALL LEVELS', at(18).getTime()],
  ]

  it('saves classes with different start times as separate events', async () => {
    const db = createDb()
    await db.save([kids, adults])
    expect(db.listed()).toEqual(both)
  })

  it('does not take over the row of a class listed later in the same scrape', async () => {
    const db = createDb()
    await db.save([adults])
    await db.save([kids, adults])
    await db.save([kids, adults])
    expect(db.listed()).toEqual(both)
  })

  it('still merges near-identical listings with the same start time', async () => {
    const db = createDb()
    await db.save([listing('Deer Tick', at(20)), listing('Deer Tick w/ Perennial', at(20))])
    expect(db.rows).toHaveLength(1)
  })

  it('still merges a retitled event from an earlier scrape', async () => {
    const db = createDb()
    await db.save([listing('Deer Tick', at(20))])
    await db.save([listing('Deer Tick w/ Perennial', at(20))])
    expect(db.listed()).toEqual([['Deer Tick w/ Perennial', at(20).getTime()]])
  })
})

describe('two showings on the same day', () => {
  it('gives each showing its own page', async () => {
    const db = createDb()
    await db.save([listing('Disney On Ice', at(13)), listing('Disney On Ice', at(17))])
    expect(new Set(db.rows.map(r => r.slug)).size).toBe(2)
  })
})

describe('detectSuspiciousDuplicates', () => {
  const older = (overrides: Partial<Row>) => ({
    title: 'Rhythm & Groove ALL LEVELS',
    startsAt: at(18),
    sourceEventId: 'adults',
    ...overrides,
  })
  const newer = {
    title: 'Rhythm & Groove (ages)',
    startsAt: at(17),
    sourceEventId: 'kids',
    createdAt: new Date(),
  }
  const runStart = new Date(Date.now() - 60_000)

  it('ignores similar events the source lists separately at different times', async () => {
    const db = createDb([older({}), newer])
    expect(await db.suspicious(runStart, new Map([['adults', at(18)], ['kids', at(17)]]))).toEqual([])
  })

  it('still flags a similar event the source no longer lists', async () => {
    const db = createDb([older({}), newer])
    expect(await db.suspicious(runStart, new Map([['kids', at(17)]]))).toHaveLength(1)
  })

  it('still flags a similar event from another source', async () => {
    const db = createDb([older({ sourceId: 'other' }), newer])
    expect(await db.suspicious(runStart, new Map([['adults', at(18)], ['kids', at(17)]]))).toHaveLength(1)
  })
})

describe('sources that supply their own event IDs', () => {
  const withId = (id: string, event: ScrapedEvent): ScrapedEvent => ({ ...event, sourceEventId: id })
  const twins = (time: Date) => [
    withId('e1', listing('Deer Tick', time)),
    withId('e2', listing('Deer Tick w/ Perennial', time)),
  ]

  it('keeps twin listings merged when both move to a new time', async () => {
    const db = createDb()
    await db.save(twins(at(19)))
    await db.save(twins(at(20)))
    await db.save(twins(at(20)))
    expect(db.listed().map(([, time]) => time)).toEqual([at(20).getTime()])
  })

  it.each([
    ['matched by title', undefined],
    ['matched by ID', 'e1'],
  ])('clears old end and door times when the start moves (%s)', async (_, id) => {
    const event = { ...listing('Red Baraat', at(14), at(16)), doorsAt: at(13), sourceEventId: id }
    const db = createDb()
    await db.save([event])
    await db.save([{ ...event, startsAt: at(18), endsAt: undefined, doorsAt: undefined }])

    expect(db.rows).toHaveLength(1)
    expect(db.rows[0]).toMatchObject({ startsAt: at(18), endsAt: null, doorsAt: null })
  })

  it('keeps the end and door times when the start is unchanged', async () => {
    const event = withId('e1', { ...listing('Red Baraat', at(14), at(16)), doorsAt: at(13) })
    const db = createDb()
    await db.save([event])
    await db.save([{ ...event, endsAt: undefined, doorsAt: undefined }])
    expect(db.rows[0]).toMatchObject({ endsAt: at(16), doorsAt: at(13) })
  })
})

describe('choosing which saved event a listing matches', () => {
  it('shows a canceled event again when it is relisted at a new time', async () => {
    const db = createDb()
    await db.save([listing('Red Baraat', at(14))])
    db.rows[0]!.isCancelled = true
    await db.save([listing('Red Baraat', at(16))])
    expect(db.listed()).toEqual([['Red Baraat', at(16).getTime()]])
  })

  it('takes over the showing closest in time', async () => {
    const community = { title: 'Open Mic', sourceId: null, source: null }
    const db = createDb([
      { ...community, startsAt: at(13) },
      { ...community, startsAt: at(17) },
    ])
    await db.save([listing('Open Mic', at(17))])
    expect(db.listed().map(([, time]) => time)).toEqual([at(13).getTime(), at(17).getTime()])
  })
})

describe('events missing from a scrape', () => {
  const show = (title: string, hour: number): ScrapedEvent => ({
    ...listing(title, at(hour)),
    sourceUrl: `https://example.com/events/${title}`,
    sourceEventId: title,
  })
  const others = [show('Minka', 13), show('Big Shrimp', 15), show('Amelia Day', 17)]

  it('cancels one the venue no longer lists', async () => {
    const db = createDb()
    await db.save([...others, show('Blitzkid', 20)])
    await db.save(others)
    expect(db.rows.find(r => r.title === 'Blitzkid')!.isCancelled).toBe(true)
  })

  it('keeps one whose page failed to load, and still cancels the rest', async () => {
    const db = createDb()
    await db.save([...others, show('Blitzkid', 20), show('Removed Show', 22)])
    const blitzkid = show('Blitzkid', 20)
    await db.save(others, [blitzkid.sourceUrl])
    expect(db.rows.filter(r => r.isCancelled).map(r => r.title)).toEqual(['Removed Show'])
  })

  it('keeps those later than the last one a cut-off list gives', async () => {
    const db = createDb()
    await db.save([...others, show('Removed Show', 16), show('Blitzkid', 20)])
    await db.save(others, [], at(17))
    expect(db.rows.filter(r => r.isCancelled).map(r => r.title)).toEqual(['Removed Show'])
  })
})

describe('events whose start time the scraper could not find', () => {
  const unknown = (title: string): ScrapedEvent => ({ ...listing(title, at(20)), startTimeUnknown: true })

  it('saves a new event with its time marked unknown', async () => {
    const db = createDb()
    await db.save([unknown('Moose Juice')])
    expect(db.rows).toMatchObject([{ title: 'Moose Juice', startTimeUnknown: true }])
  })

  it('keeps a saved time instead of writing the default over it', async () => {
    const db = createDb()
    await db.save([listing('Bluegrass Jam', at(15), at(17))])
    await db.save([unknown('Bluegrass Jam')])
    expect(db.rows).toHaveLength(1)
    expect(db.rows[0]).toMatchObject({ startsAt: at(15), endsAt: at(17), startTimeUnknown: false })
  })

  it('fills in the time once the scraper finds it', async () => {
    const db = createDb()
    await db.save([unknown('Moose Juice')])
    await db.save([listing('Moose Juice', at(18))])
    expect(db.rows).toHaveLength(1)
    expect(db.rows[0]).toMatchObject({ startsAt: at(18), startTimeUnknown: false })
  })

  it('takes the time from a lower priority source that knows it', async () => {
    const db = createDb([
      { title: 'Moose Juice', startsAt: at(20), startTimeUnknown: true, sourceId: 'other', source: { priority: 1 } },
    ])
    await db.save([listing('Moose Juice', at(18))])
    expect(db.rows).toHaveLength(1)
    expect(db.rows[0]).toMatchObject({ startsAt: at(18), startTimeUnknown: false })
  })

  it('keeps the saved day when the scraper may only know the UTC date, as at Haze', async () => {
    const db = createDb()
    await db.save([{ ...listing('Karaoke', at(21)), sourceEventId: 'haze-karaoke' }])
    const nextDay = new Date(at(18).getTime() + 24 * 60 * 60 * 1000)
    await db.save([{ ...listing('Karaoke', nextDay), sourceEventId: 'haze-karaoke', startTimeUnknown: true }])
    expect(db.rows).toHaveLength(1)
    expect(db.rows[0]).toMatchObject({ startsAt: at(21), startTimeUnknown: false })
  })

  it('moves a saved event to its new day even when the new listing gives no time', async () => {
    const db = createDb()
    await db.save([{ ...listing('Elew Trio', at(15), at(17)), sourceEventId: 'elew' }])
    const later = new Date(at(20).getTime() + 5 * 24 * 60 * 60 * 1000)
    await db.save([{ ...listing('Elew Trio', later), sourceEventId: 'elew', startTimeUnknown: true, dateIsLocal: true }])
    expect(db.rows).toHaveLength(1)
    expect(db.rows[0]).toMatchObject({ startsAt: later, startTimeUnknown: true, endsAt: null, doorsAt: null })
  })
})

describe('listings the scraper could not read', () => {
  const shows = ['A', 'B', 'C', 'D'].map((name, i) => ({ ...listing(`Band ${name} Quartet ${i}`, at(12 + i)), sourceEventId: `room-${name}` }))

  it('stay up, named by address or by id', async () => {
    const db = createDb()
    await db.save(shows)
    await db.save(shows.slice(0, 3), ['room-D'])
    expect(db.listed()).toHaveLength(4)
    await db.save(shows.slice(0, 3))
    expect(db.listed()).toHaveLength(3)
  })

  it('keep their saved text when only their own page was not read', async () => {
    const db = createDb()
    const text = (row: unknown) => (row as { description?: string | null }).description
    await db.save([{ ...shows[0]!, description: 'An evening of old songs.' }, { ...shows[1]!, detailsUnread: true }])
    await db.save([{ ...shows[0]!, detailsUnread: true }, { ...shows[1]!, description: 'New songs.' }])
    expect(db.rows.map(text)).toEqual(['An evening of old songs.', 'New songs.'])
    // Read, and it has none now
    await db.save([shows[0]!])
    expect(text(db.rows[0])).toBeNull()
  })
})

describe('ids made from the time and the name', () => {
  const slot = (name: string, more: Partial<ScrapedEvent> = {}) => ({ ...listing(name, at(19)), sourceEventId: `room-1900-${name.toLowerCase().replace(/\W+/g, '-')}`, ...more })

  it('give a new band in the slot its own event, without the old one\'s tickets', async () => {
    const db = createDb()
    await db.save([slot('Old Band', { ticketUrl: 'https://t.test/111', coverCharge: 'Free' }), listing('Late Show', at(22)), listing('Matinee', at(13))])
    await db.save([slot('Completely Different Act'), listing('Late Show', at(22)), listing('Matinee', at(13))])
    const [act] = db.rows.filter(r => r.title === 'Completely Different Act') as Array<{ ticketUrl?: string; coverCharge?: string }>
    expect([act?.ticketUrl, act?.coverCharge]).toEqual([undefined, undefined])
    expect(db.listed().map(([title]) => title)).toEqual(['Matinee', 'Completely Different Act', 'Late Show'])
  })

  it('keep the event when only the spelling changes', async () => {
    const db = createDb()
    await db.save([slot('Hot Tamale Brass Bnd')])
    await db.save([slot('Hot Tamale Brass Band')])
    expect(db.rows).toHaveLength(1)
    expect(db.listed()).toEqual([['Hot Tamale Brass Band', at(19).getTime()]])
  })
})

describe('links and markup from a venue\'s page', () => {
  it('are saved only when they are safe to click and show', async () => {
    const db = createDb()
    const bad = { ...listing('A Band', at(20)), sourceEventId: 'a', description: '<p>Songs</p><img/onerror=alert(1) src=x>', ticketUrl: 'javascript:alert(1)//evt=1', sourceUrl: 'javascript:alert(2)' }
    const good = { ...listing('Another Band', at(22)), sourceEventId: 'b', ticketUrl: 'mailto:info@room.test' }
    for (let run = 0; run < 2; run++) await db.save([bad, good])
    expect(JSON.stringify(db.rows)).not.toMatch(/javascript:|onerror/)
    expect(db.rows[1]).toMatchObject({ ticketUrl: 'mailto:info@room.test', sourceUrl: 'https://example.com/calendar' })
  })

  it('still match a page that failed to load, however its address was written', async () => {
    const db = createDb()
    const shows = ['Quartet', 'Orchestra', 'Trio', 'Choir'].map((title, i) => ({ ...listing(title, at(12 + i)), sourceEventId: title, sourceUrl: `//band.example/${title}` }))
    await db.save(shows)
    await db.save(shows.slice(0, 3), ['//band.example/Choir'])
    expect(db.listed()).toHaveLength(4)
  })
})
