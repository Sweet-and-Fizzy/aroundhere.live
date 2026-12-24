import { describe, it, expect, vi, beforeEach } from 'vitest'

const classifyWithFallback = vi.fn()
vi.mock('../../services/classifier', () => ({ classifier: { classifyWithFallback } }))
vi.mock('../../services/embeddings', () => ({
  generateEmbeddings: vi.fn(async () => []),
  buildEventEmbeddingText: vi.fn(() => ''),
}))
vi.mock('../../services/notifications', () => ({ sendSlackNotification: vi.fn(), deliverSlackNotification: vi.fn() }))

const { classifyPendingEvents, classifySingleEvent } = await import('../classify-events')

const EVENT = { id: 'e1', title: 'Show', description: null, genres: [], venue: { name: 'The Drake' } }

function createDb({ linked = [] as string[], known = [] as string[], verified = [] as string[] } = {}) {
  const artists = [...linked, ...known, ...verified].map(slug => ({
    id: `id-${slug}`,
    name: slug,
    slug,
    spotifyMatchStatus: verified.includes(slug) ? 'VERIFIED' : 'NO_MATCH',
  }))
  const links = linked.map((slug, i) => ({ eventId: 'e1', artistId: `id-${slug}`, order: i + 1 }))
  let pending = true
  const prisma = {
    $queryRaw: async () => [],
    event: {
      findUnique: async () => EVENT,
      findMany: async ({ where }: { where: { classificationAttempts?: { lt?: number } } }) => {
        if (!where.classificationAttempts?.lt || !pending) return []
        pending = false
        return [EVENT]
      },
      update: async () => ({}),
      updateMany: async () => ({}),
    },
    artist: {
      findMany: async ({ where }: { where: { slug: { in: string[] } } }) =>
        artists.filter(a => where.slug.in.includes(a.slug)),
      create: async ({ data }: { data: { name: string; slug: string } }) => {
        if (data.name === 'Broken') throw new Error('db down')
        const artist = { id: `id-${data.slug}`, spotifyMatchStatus: 'PENDING', ...data }
        artists.push(artist)
        return artist
      },
    },
    eventArtist: {
      count: async () => links.length,
      create: async ({ data }: { data: (typeof links)[number] }) => links.push(data),
    },
  }
  return {
    prisma: prisma as never,
    artists,
    lineup: () => links.sort((a, b) => a.order - b.order).map(l => l.artistId),
  }
}

const classifyAs = (artists: string[]) =>
  classifyWithFallback.mockResolvedValue([
    { eventId: 'e1', isMusic: true, eventType: 'MUSIC', canonicalGenres: [], confidence: 1, artists },
  ])

describe('linking artists when events are classified', () => {
  beforeEach(() => vi.clearAllMocks())

  it('links the whole lineup in order, reusing known artists', async () => {
    const db = createDb({ known: ['zyn'] })
    classifyAs(['Moon Hollow', 'ZYN'])
    await classifyPendingEvents(db.prisma)
    expect(db.lineup()).toEqual(['id-moon-hollow', 'id-zyn'])
    expect(db.artists).toHaveLength(2)
  })

  it('links artists for a single approved submission', async () => {
    const db = createDb()
    classifyAs(['Moon Hollow'])
    await classifySingleEvent(db.prisma, 'e1')
    expect(db.lineup()).toEqual(['id-moon-hollow'])
  })

  it('leaves an existing lineup alone', async () => {
    const db = createDb({ linked: ['chosen-by-hand'] })
    classifyAs(['Moon Hollow'])
    await classifyPendingEvents(db.prisma)
    expect(db.lineup()).toEqual(['id-chosen-by-hand'])
  })

  it('still links the rest, and finishes classifying, when one artist fails to save', async () => {
    const db = createDb()
    classifyAs(['Broken', 'ZYN'])
    expect((await classifyPendingEvents(db.prisma)).failed).toBe(0)
    expect(db.lineup()).toEqual(['id-zyn'])
  })

  it.each([
    ['The Buddy McEarns Band', 'buddy-mcearns'],
    ['John Spignesi Trio', 'john-spignesi'],
    ['Nancy Howard and Friends', 'nancy-howard'],
    ['Colin Jalbert & Friends', 'colin-jalbert'],
    ['The Holy Oaks', 'holy-oaks'],
    ['Suitcase Junket', 'the-suitcase-junket'],
    ['Nidia Góngora', 'nidia-gongora'],
  ])('links %s to the artist already known as %s', async (name, slug) => {
    const db = createDb({ known: [slug] })
    classifyAs([name])
    await classifyPendingEvents(db.prisma)
    expect(db.lineup()).toEqual([`id-${slug}`])
  })

  it('prefers a verified artist over an unverified spelling of the same name', async () => {
    const db = createDb({ known: ['buddy-mcearns-band'], verified: ['buddy-mcearns'] })
    classifyAs(['Buddy McEarns Band'])
    await classifyPendingEvents(db.prisma)
    expect(db.lineup()).toEqual(['id-buddy-mcearns'])
  })

  it('does not reduce a name to nothing but "band"', async () => {
    const db = createDb({ verified: ['band', 'the'] })
    classifyAs(['The Band'])
    await classifyPendingEvents(db.prisma)
    expect(db.lineup()).toEqual(['id-the-band'])
  })
})
