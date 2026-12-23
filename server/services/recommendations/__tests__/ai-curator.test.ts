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
})
