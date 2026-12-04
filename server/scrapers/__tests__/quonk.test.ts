import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseQuonkFeed } from '../venues/quonk'

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const fixture = readFileSync(join(fixturesDir, 'quonk-events.json'), 'utf-8')

describe('parseQuonkFeed', () => {
  const events = parseQuonkFeed(fixture)

  it('extracts every event in the feed', () => {
    // Fixture captured 2026-12-03: 10 events, Nov 30 to Dec 22 Eastern
    expect(events).toHaveLength(10)
  })

  it('gives each occurrence of a recurring night its own id', () => {
    const jams = events.filter(e => e.title === 'Improv Jam')
    expect(jams).toHaveLength(4)
    const ids = events.map(e => e.sourceEventId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps the true instant for evening shows that fall on the next UTC day', () => {
    // Thursday Dec 10, 8:00 PM Eastern
    const show = events.find(e => e.title === 'Dungeons & Draglesque')
    expect(show).toBeDefined()
    expect(show!.startsAt.toISOString()).toBe('2026-12-11T01:00:00.000Z')
    expect(show!.endsAt?.toISOString()).toBe('2026-12-11T03:00:00.000Z')
  })

  it('maps the id, links and flyer', () => {
    const game = events.find(e => e.sourceEventId === 'quonk-417cbb84-cf5d-4227-9b7d-2f4ccf9dc76c')
    expect(game).toBeDefined()
    expect(game!.title).toBe('Blood on the Clocktower')
    expect(game!.sourceUrl).toBe('https://platform.quonkhampton.com/embed/417cbb84-cf5d-4227-9b7d-2f4ccf9dc76c')
    expect(game!.ticketUrl).toBe(game!.sourceUrl)
    expect(game!.imageUrl).toMatch(/^https:\/\/.+\/flyers\/.+\.webp$/)
  })

  it('builds the description from the tagline and short description', () => {
    const game = events.find(e => e.title === 'Blood on the Clocktower')
    expect(game!.description).toContain('<p><strong>A guided night of mystery, deception, and lively debate.</strong></p>')
    expect(game!.description).toContain('led by an in-house Quonk Storyteller')
  })

  it('reads an age restriction stated in the description', () => {
    const cinema = events.find(e => e.title === 'Meadow City Cinema')
    expect(cinema!.ageRestriction).toBe('EIGHTEEN_PLUS')
    const jam = events.find(e => e.title === 'Improv Jam')
    expect(jam!.ageRestriction).toBeUndefined()
  })

  it('escapes HTML in feed text', () => {
    const body = JSON.stringify({
      events: [{ id: 'x', title: 'Show', tagline: 'Rock & <roll>', startsAt: '2026-12-11T01:00:00+00:00' }],
    })
    expect(parseQuonkFeed(body)[0]!.description).toBe('<p><strong>Rock &amp; &lt;roll&gt;</strong></p>')
  })

  it('skips entries without an id, title or valid start', () => {
    const body = JSON.stringify({
      events: [
        { title: 'No id', startsAt: '2026-12-11T01:00:00+00:00' },
        { id: 'a', startsAt: '2026-12-11T01:00:00+00:00' },
        { id: 'b', title: 'Bad date', startsAt: 'soon' },
      ],
    })
    expect(parseQuonkFeed(body)).toEqual([])
  })

  it('throws when the feed is not the expected shape', () => {
    expect(() => parseQuonkFeed('{"error":"nope"}')).toThrow('no events array')
    expect(() => parseQuonkFeed('<html>')).toThrow()
  })
})
