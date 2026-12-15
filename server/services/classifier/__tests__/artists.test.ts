import { describe, it, expect, vi, beforeEach } from 'vitest'

const create = vi.fn()
vi.mock('../../../utils/anthropic', () => ({ default: { messages: { create } } }))
vi.mock('../../llm', () => ({ reportModelFailure: vi.fn() }))
vi.mock('../../alerting', () => ({ reportProviderFailure: vi.fn() }))

const { classifier } = await import('../index')

async function artistsFor(
  event: { title: string; description?: string },
  reply: Record<string, unknown>
) {
  create.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify([{ eventId: 'e1', isMusic: true, eventType: 'MUSIC', ...reply }]) }],
  })
  const [result] = await classifier.classifyBatch([{ id: 'e1', ...event }])
  return result!.artists
}

describe('classifier artists', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps every performer in billing order', async () => {
    const title = 'Makeshift Hammer // DiTrani Brothers // Kivimäe'
    const artists = ['Makeshift Hammer', 'DiTrani Brothers', 'Kivimäe']
    expect(await artistsFor({ title }, { artists })).toEqual(artists)
  })

  it('accepts a performer named only in the description', async () => {
    const event = { title: 'Jazz at the Barn', description: 'Featuring Will Hudgins on vibes.' }
    expect(await artistsFor(event, { artists: ['Will Hudgins'] })).toEqual(['Will Hudgins'])
  })

  it('drops names that appear nowhere in the listing', async () => {
    expect(await artistsFor({ title: 'Tribute Night' }, { artists: ['Joni Mitchell'] })).toEqual([])
  })

  it('does not count part of a longer word as a mention', async () => {
    expect(await artistsFor({ title: 'Jennifer Smith' }, { artists: ['Jenn'] })).toEqual([])
  })

  it('matches across case, accents, possessives and ampersands', async () => {
    const event = { title: "LEXI WEEGE’S Band with Angelique Kidjo, Weaver & Friends" }
    const artists = ['Lexi Weege', 'Angélique Kidjo', 'Weaver and Friends']
    expect(await artistsFor(event, { artists })).toEqual(artists)
  })

  it('drops placeholders and repeats', async () => {
    const artists = ['ZYN', 'TBA', 'Zyn', 'tbd', 'More TBA']
    expect(await artistsFor({ title: 'ZYN, TBA, tbd, more tba' }, { artists })).toEqual(['ZYN'])
  })


  it.each([undefined, null, 'ZYN', [null, 3, ' ']])('survives malformed artists: %j', async artists => {
    expect(await artistsFor({ title: 'ZYN 3' }, { artists })).toEqual([])
  })

  it.each(['COMEDY', 'SPOKEN_WORD', 'THEATER', 'DANCE', 'DRAG', 'FILM', 'PARTY', 'OTHER'])(
    'keeps the people a %s event is about',
    async eventType => {
      const reply = { isMusic: false, eventType, artists: ['Paula Poundstone'] }
      expect(await artistsFor({ title: 'Paula Poundstone' }, reply)).toEqual(['Paula Poundstone'])
    }
  )

  it.each(['GAMES', 'WORKSHOP', 'FITNESS', 'MARKET', 'PRIVATE'])(
    'lists nobody for a %s event',
    async eventType => {
      const reply = { isMusic: false, eventType, artists: ['Sharon MacDonald'] }
      expect(await artistsFor({ title: 'Class with Sharon MacDonald' }, reply)).toEqual([])
    }
  )
})
