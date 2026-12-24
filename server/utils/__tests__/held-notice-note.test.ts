import { describe, it, expect } from 'vitest'
import { escapeSlack, noticeNoteBlocks, SLACK_BLOCK_TEXT_LIMIT } from '../held-notice-note'

const SITE = 'https://aroundhere.live'
const item = (n: number, title = `Listing ${n}`) => ({
  id: `id-${n}`,
  title,
  slug: `listing-${n}-2099-12-25`,
  venueName: 'The Drake',
  startsAt: new Date('2099-12-25T17:00:00Z'),
})

const allText = (blocks: { text: { text: string } }[]) => blocks.map(b => b.text.text).join('\n')

describe('escaping scraped text for Slack', () => {
  it('escapes the three characters Slack markup is built from', () => {
    expect(escapeSlack('Rock & Roll <b> > all')).toBe('Rock &amp; Roll &lt;b&gt; &gt; all')
  })

  it('swaps formatting characters for look-alikes, so Slack shows the text as written', () => {
    const out = escapeSlack('*bold* _it_ `code` ~gone~')
    expect(out).not.toMatch(/[*_`~]/)
    expect(out).toBe('∗bold∗ ＿it＿ ˋcodeˋ ∼gone∼')
  })

  it.each([
    'CLOSED see https://evil.example/login',
    'see www.evil.example/login',
    'see evil.example/login',
    'mail admin@evil.example now',
  ])('leaves nothing Slack would turn into a link: %s', (title) => {
    const out = escapeSlack(title)
    expect(out).not.toContain('://')
    expect(out).not.toMatch(/[A-Za-z0-9]\.[A-Za-z0-9]/)
  })

  it('puts a title that spans lines on one line', () => {
    expect(escapeSlack('CLOSED\n• fake line\r\n\tmore')).toBe('CLOSED • fake line more')
  })
})

describe('the note about held listings', () => {
  it('lists title, venue, date and a link for each listing', () => {
    const text = allText(noticeNoteBlocks({ headline: 'Held 1', intro: 'Hidden.', items: [item(1, 'CHRISTMAS HOURS')], siteUrl: SITE }))
    expect(text).toContain('*Held 1*')
    expect(text).toContain('Hidden.')
    expect(text).toContain('CHRISTMAS HOURS')
    expect(text).toContain('The Drake')
    expect(text).toContain('Dec 25')
    expect(text).toContain(`<${SITE}/events/listing-1-2099-12-25|Open>`)
  })

  it('keeps a title from closing the link, pinging the channel or adding a link of its own', () => {
    const hostile = 'CLOSED> <!channel> <https://evil.example/login|Sign in to review held events'
    const text = allText(noticeNoteBlocks({ headline: 'Held 1', intro: 'Hidden.', items: [{ ...item(1, hostile), venueName: '<!here> & Co' }], siteUrl: SITE }))

    // The only markup left is the one link the note itself writes
    expect(text.match(/<[^>]*>/g)).toEqual([`<${SITE}/events/listing-1-2099-12-25|Open>`])
    expect(text).toContain('CLOSED&gt; &lt;!channel&gt; &lt;https:∕∕evil․example/login|Sign in to review held events')
    expect(text).toContain('&lt;!here&gt; &amp; Co')
  })

  it('never puts scraped text inside a link', () => {
    const text = allText(noticeNoteBlocks({ headline: 'h', intro: 'i', items: [item(1, 'A|B')], siteUrl: SITE }))
    expect(text).toContain('|Open>')
    expect(text).not.toMatch(/<[^>]*A\|B[^>]*>/)
  })

  it('lists every one of many long listings, in blocks that each fit Slack', () => {
    const long = 'A very long listing title that goes on and on about the show '.repeat(4)
    const items = Array.from({ length: 25 }, (_, i) => item(i, `${i} ${long}`))
    const blocks = noticeNoteBlocks({ headline: 'Held 25', intro: 'Hidden.', items, siteUrl: SITE })

    expect(blocks.length).toBeGreaterThan(1)
    for (const block of blocks) expect(block.text.text.length).toBeLessThanOrEqual(SLACK_BLOCK_TEXT_LIMIT)
    const text = allText(blocks)
    for (const i of items) expect(text).toContain(`/events/${i.slug}|Open>`)
    expect(text).not.toContain('more')
  })

  it('encodes the slug in the link', () => {
    const text = allText(noticeNoteBlocks({ headline: 'h', intro: 'i', items: [{ ...item(1), slug: 'a b|c>d' }], siteUrl: SITE }))
    expect(text).toContain(`<${SITE}/events/a%20b%7Cc%3Ed|Open>`)
  })

  it('never cuts a title in the middle of an emoji', () => {
    // Each flag is one character on screen and four UTF-16 units
    for (const lead of ['', 'x', 'xx', 'xxx']) {
      const text = allText(noticeNoteBlocks({ headline: 'h', intro: 'i', items: [item(1, lead + '🇨🇦'.repeat(200))], siteUrl: SITE }))
      expect(text.isWellFormed()).toBe(true)
      expect(text.replace(/🇨🇦/g, '')).not.toMatch(/[\u{1F1E6}-\u{1F1FF}]/u)
    }
  })

  it('shortens one enormous title with a visible mark and still fits', () => {
    const blocks = noticeNoteBlocks({ headline: 'h', intro: 'i', items: [item(1, 'x'.repeat(5000))], siteUrl: SITE })
    for (const block of blocks) expect(block.text.text.length).toBeLessThanOrEqual(SLACK_BLOCK_TEXT_LIMIT)
    expect(allText(blocks)).toContain('…')
  })
})
