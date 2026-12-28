import { describe, expect, it } from 'vitest'
import { safeLink } from '../safeLink'

describe('safeLink', () => {
  it.each(['https://band.test/tickets?a=1&b=2', 'http://band.test', 'mailto:info@room.test', 'tel:+14135550100', 'HTTPS://BAND.TEST/x'])('keeps %s as written', (link) => {
    expect(safeLink(link)).toBe(link)
  })

  it('completes an address with no scheme', () => {
    expect(safeLink('  www.band.test/tickets ')).toBe('https://www.band.test/tickets')
    expect(safeLink('//band.test/x')).toBe('https://band.test/x')
  })

  it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', '\u0001javascript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', 'file:///etc/passwd', '/admin', '#', 'at the door', '10.50', '8.30pm', '', null, undefined, 7])('gives nothing for %s', (link) => {
    expect(safeLink(link)).toBeUndefined()
  })
})
