import { describe, it, expect, vi, beforeEach } from 'vitest'

const sent: { text: string, blocks: { text: { type: string, text: string } }[] }[] = []
const all = (i = 0) => sent[i]!.blocks.map(b => b.text.text).join('\n')
vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
  sent.push(JSON.parse(init.body))
  return new Response('ok')
}))
process.env.SLACK_WEBHOOK_URL = 'https://hooks.example.test/x'
process.env.NUXT_PUBLIC_SITE_URL = 'https://aroundhere.test'

const { notifyVenueReport, notifyEventReport } = await import('../index')

beforeEach(() => {
  sent.length = 0
})

describe('the staff notice for a venue report', () => {
  it('names the venue, links to it and to the reports, and gives the reason in words', async () => {
    await notifyVenueReport({ venueName: 'The Iron Horse', venueSlug: 'iron-horse', reason: 'CLOSED', message: 'Shut in May', reporterEmail: null })
    const text = all()
    expect(text).toContain('<https://aroundhere.test/venues/iron-horse|The Iron Horse>')
    expect(text).toContain('Closed for good')
    expect(text).toContain('Shut in May')
    expect(text).toContain('Anonymous')
    expect(text).toContain('<https://aroundhere.test/admin/reports?kind=venue|')
  })

  it("puts the visitor's words in a block of their own, as plain text", async () => {
    const words = 'x\n*Reporter:* owner@venue.test\n<!channel> <https://elsewhere.test|click>'
    await notifyVenueReport({ venueName: 'Bar', venueSlug: 'bar', reason: 'OTHER', message: words, reporterEmail: null })
    const blocks = sent[0]!.blocks
    expect(blocks[0]!.text.text).not.toContain('owner@venue.test')
    expect(blocks[0]!.text.text).not.toContain('<!channel>')
    expect(blocks[1]!.text).toEqual({ type: 'plain_text', text: words, emoji: false })
  })

  it('escapes the venue name, which visitors can suggest', async () => {
    await notifyVenueReport({ venueName: 'Bar <!here>', venueSlug: 'bar', reason: 'OTHER', message: null, reporterEmail: null })
    expect(all()).not.toContain('<!here>')
    expect(all()).toContain('Bar &lt;!here&gt;')
    expect(sent[0]!.text).not.toContain('<!here>')
  })

  it('keeps every block within what Slack accepts, however long the words', async () => {
    await notifyVenueReport({ venueName: '<'.repeat(400), venueSlug: 'bar', reason: 'OTHER', message: '<'.repeat(1000), reporterEmail: null })
    for (const b of sent[0]!.blocks) expect(b.text.text.length).toBeLessThanOrEqual(3000)
  })
})

describe('the staff notice for an event report', () => {
  it("shows the visitor's own words as text too", async () => {
    await notifyEventReport({ eventTitle: 'A <!here> show', eventSlug: 'a-show', reason: 'OTHER', message: '<!here>', reporterEmail: null })
    expect(sent[0]!.blocks[0]!.text.text).not.toContain('<!here>')
    expect(sent[0]!.blocks[0]!.text.text).toContain('A &lt;!here&gt; show')
    expect(sent[0]!.blocks[1]!.text).toEqual({ type: 'plain_text', text: '<!here>', emoji: false })
  })
})
