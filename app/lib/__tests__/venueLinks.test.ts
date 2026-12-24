import { describe, it, expect } from 'vitest'
import { venueLinksHtml } from '../venueLinks'

describe('the venue links written into the page for readers without scripts', () => {
  it('are a heading and a list of links per area', () => {
    const html = venueLinksHtml([
      { area: 'Berkshires', venues: [{ name: 'Barrington Hall', slug: 'barrington-hall' }] },
      { area: 'Pioneer Valley', venues: [{ name: 'Iron Horse', slug: 'iron-horse' }, { name: 'Stone Church', slug: 'stone-church' }] },
    ])
    expect(html).toBe(
      '<h2>Venues by area</h2>' +
      '<h3>Berkshires</h3><ul><li><a href="/venues/barrington-hall">Barrington Hall</a></li></ul>' +
      '<h3>Pioneer Valley</h3><ul><li><a href="/venues/iron-horse">Iron Horse</a></li><li><a href="/venues/stone-church">Stone Church</a></li></ul>',
    )
  })

  it('put venues with no area under "More venues"', () => {
    expect(venueLinksHtml([{ area: null, venues: [{ name: 'Nowhere Hall', slug: 'nowhere-hall' }] }]))
      .toContain('<h3>More venues</h3><ul><li><a href="/venues/nowhere-hall">Nowhere Hall</a></li></ul>')
  })

  it('cannot be broken out of by a name or a slug', () => {
    const html = venueLinksHtml([{ area: 'A & B <i>', venues: [{ name: '</noscript><script>x()</script> "Q" & Co', slug: 'a"b/c d' }] }])
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('</noscript>')
    expect(html).toContain('<h3>A &amp; B &lt;i&gt;</h3>')
    expect(html).toContain('href="/venues/a%22b%2Fc%20d"')
    expect(html).toContain('&lt;/noscript&gt;&lt;script&gt;x()&lt;/script&gt; &quot;Q&quot; &amp; Co')
  })

  it('is nothing when there are no venues', () => {
    expect(venueLinksHtml([])).toBe('')
  })
})
