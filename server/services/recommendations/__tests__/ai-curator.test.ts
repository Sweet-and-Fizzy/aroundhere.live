import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ScoredEvent, UserProfile } from '../index'

const complete = vi.fn()
let failing = false
vi.mock('../../llm', () => ({
  llmService: {
    complete: async (...args: unknown[]) => {
      if (failing) throw new Error('down')
      return complete(...args)
    },
  },
}))
vi.mock('../../llm/models', () => ({ MODELS: { curator: 'test-model' } }))

const { curateEvents, summaryLine } = await import('../ai-curator')

function candidate(id: string, reasons: string[], summary: string | null = null): ScoredEvent {
  return {
    event: {
      id,
      title: `Show ${id}`,
      startsAt: new Date('2026-12-26T00:00:00Z'),
      artists: [],
      venue: { name: 'Iron Horse' },
      canonicalGenres: ['folk'],
      summary,
    },
    score: 0.8,
    reasons,
  } as unknown as ScoredEvent
}

const profile = {
  favoriteArtistIds: [],
  favoriteVenueIds: ['v1'],
  favoriteGenres: ['folk'],
  favoriteEventTypes: [],
  interestDescription: null,
} as unknown as UserProfile

function reply(notes: Record<string, string>) {
  return {
    content: JSON.stringify(Object.entries(notes).map(([eventId, explanation]) => ({ eventId, explanation }))),
    usage: { totalTokens: 10 },
  }
}

describe('summaryLine', () => {
  it('uses a short summary as it is', () => {
    expect(summaryLine('  Four songwriters trading songs in the round.  ')).toBe('Four songwriters trading songs in the round.')
  })

  it('keeps only the first sentence of a long summary', () => {
    const first = 'A ten-piece big band plays swing standards and holiday tunes for dancers, with a free beginner lesson before the first set.'
    expect(summaryLine(`${first} Doors open at six and the kitchen serves a full dinner menu until nine, with table seating available by reservation.`)).toBe(first)
  })

  it('cuts a long single sentence at a word and marks the cut', () => {
    const line = summaryLine('An evening of ' + 'traditional ballads and tunes '.repeat(10) + 'from the British Isles')
    expect(line.length).toBeLessThanOrEqual(160)
    expect(line.endsWith('…')).toBe(true)
    expect(line).not.toMatch(/\s…$/)
  })

  it('does not treat "St." or an initial as the end of a sentence', () => {
    const long = 'Dr. John tribute night at the St. James room with a seven-piece band playing New Orleans piano classics, second-line rhythms and brass for a full evening of dancing and more.'
    expect(summaryLine(long).endsWith('…')).toBe(true)
  })

  it('gives nothing for a missing summary', () => {
    expect(summaryLine(null)).toBe('')
    expect(summaryLine('   ')).toBe('')
  })
})

describe('curateEvents', () => {
  beforeEach(() => {
    complete.mockReset()
    failing = false
  })

  it("shows the event's own summary under a pick, not text from the reply", async () => {
    complete.mockResolvedValue(reply({ a: 'Matches your preferences.', b: '' }))
    const { picks } = await curateEvents(
      [candidate('a', [], 'Four songwriters trading songs in the round.'), candidate('b', [])],
      profile, { sectionType: 'weekend' })
    expect(picks.map(p => [p.event.id, p.explanation])).toEqual([
      ['a', 'Four songwriters trading songs in the round.'],
      ['b', ''],
    ])
  })

  it('keeps the summary when the chooser fails', async () => {
    failing = true
    const { picks } = await curateEvents([candidate('a', ['At Iron Horse, a favorite venue'], 'Gypsy jazz trio.')], profile, { sectionType: 'weekend' })
    expect(picks[0]!.explanation).toBe('Gypsy jazz trio.')
  })

  it('keeps the summary when the reply cannot be read', async () => {
    complete.mockResolvedValue({ content: 'not json', usage: { totalTokens: 1 } })
    const { picks } = await curateEvents([candidate('a', ['folk music'], 'Gypsy jazz trio.')], profile, { sectionType: 'weekend' })
    expect(picks[0]!.explanation).toBe('Gypsy jazz trio.')
  })

  it('asks only for a choice of shows', async () => {
    complete.mockResolvedValue(reply({}))
    await curateEvents([candidate('a', ['At Iron Horse, a favorite venue'])], profile, { sectionType: 'weekend' })
    const { systemPrompt } = complete.mock.calls[0]![0] as { systemPrompt: string }
    expect(systemPrompt).not.toContain('explanation')
    expect(systemPrompt).not.toContain('Describe the show')
  })
  it('is told the kinds of event chosen, and the kind of each candidate', async () => {
    complete.mockResolvedValue(reply({}))
    const night = candidate('a', ['Comedy event'])
    night.event.eventType = 'COMEDY'
    await curateEvents([night], { ...profile, favoriteEventTypes: ['COMEDY', 'SPOKEN_WORD'] }, { sectionType: 'weekend' })
    const { systemPrompt, messages } = complete.mock.calls[0]![0] as { systemPrompt: string; messages: Array<{ content: string }> }
    expect(systemPrompt).toContain('Favorite kinds of event: Comedy, Spoken Word')
    expect(systemPrompt).not.toContain('music fan')
    expect(messages[0]!.content).toContain('Kind: Comedy')
  })
})

describe('picks when there is music and other kinds to choose from', () => {
  const of = (id: string, score: number, isMusic: boolean) => {
    const c = candidate(id, [])
    return { ...c, score, event: { ...c.event, isMusic } } as ScoredEvent
  }
  const list = [...[0, 1, 2, 3, 4].map(i => of(`game${i}`, 0.23, false)), ...[0, 1, 2, 3, 4].map(i => of(`folk${i}`, 0.19, true))]
  const pick = async () => (await curateEvents(list, profile, { maxPicks: 6, sectionType: 'weekend' })).picks.map(p => p.event.id)
  const half = ['game0', 'game1', 'game2', 'folk0', 'folk1', 'folk2']

  beforeEach(() => { failing = false })

  it('gives other kinds no more than half of them, whatever comes back', async () => {
    complete.mockResolvedValue(reply(Object.fromEntries(['game0', 'game1', 'game2', 'game3', 'game4', 'folk0'].map(id => [id, '']))))
    expect(await pick()).toEqual(['game0', 'game1', 'game2', 'folk0'])
  })

  it('says how many places other kinds have, only when there are any', async () => {
    complete.mockResolvedValue(reply({ folk0: '' }))
    await pick()
    expect(JSON.stringify(complete.mock.lastCall)).toContain('between 2 and 3 of them')
    await curateEvents([list[0]!, ...list.slice(5)], profile, { maxPicks: 6, sectionType: 'weekend' })
    expect(JSON.stringify(complete.mock.lastCall)).toContain('Make 1 of them')
    await curateEvents(list.filter(c => c.event.isMusic), profile, { maxPicks: 6, sectionType: 'weekend' })
    expect(JSON.stringify(complete.mock.lastCall)).not.toContain('not music')
  })

  it('does so when nothing readable comes back', async () => {
    complete.mockResolvedValue({ content: 'sorry', usage: { totalTokens: 1 } })
    expect(await pick()).toEqual(half)
  })

  it('does so when the request fails', async () => {
    failing = true
    expect(await pick()).toEqual(half)
    failing = false
  })
})

describe('picks in another area', () => {
  it('asks for ones worth a trip', async () => {
    await curateEvents([candidate('a', ['folk music'])], profile, { maxPicks: 3, sectionType: 'other_area' })
    expect(complete.mock.lastCall![0].systemPrompt).toContain('worth the trip')
  })
})

describe('a short list of picks', () => {
  it('still has the kinds chosen to pick from, though music scores higher', async () => {
    const of = (id: string, score: number, isMusic: boolean) => {
      const c = candidate(id, [])
      return { ...c, score, event: { ...c.event, isMusic } } as ScoredEvent
    }
    const ranked = [...Array.from({ length: 7 }, (_, i) => of(`band${i}`, 0.9 - i / 100, true)), of('comic1', 0.23, false), of('comic2', 0.23, false), of('comic3', 0.23, false)]
    failing = true
    const { picks } = await curateEvents(ranked, profile, { maxPicks: 3, sectionType: 'other_area' })
    failing = false
    expect(picks).toHaveLength(3)
    expect(picks.some(p => p.event.id.startsWith('comic'))).toBe(true)
  })
})
