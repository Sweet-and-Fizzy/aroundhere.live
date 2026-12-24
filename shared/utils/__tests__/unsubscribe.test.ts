import { describe, it, expect } from 'vitest'
import { unsubscribeCopy, unsubscribeKindOf } from '../unsubscribe'

describe('the unsubscribe page', () => {
  it('reads which kind of mail a link is for', () => {
    expect(unsubscribeKindOf('u1.artist-alerts.abc')).toBe('artist-alerts')
    expect(unsubscribeKindOf('u1.abc')).toBe('weekly')
    expect(unsubscribeKindOf('u1.something-else.abc')).toBe('weekly')
    expect(unsubscribeKindOf(undefined)).toBe('weekly')
    expect(unsubscribeKindOf(['u1.artist-alerts.abc'])).toBe('weekly')
  })

  it('says plainly that artist alerts were turned off, and how to turn them back on', () => {
    const copy = unsubscribeCopy('artist-alerts')
    expect(copy.heading).toBe('Artist alerts')
    expect(copy.ask).toBe('Stop getting emails when artists you follow have new shows in your area?')
    expect(copy.done).toBe('Artist alerts are off. You still follow the same artists. You can turn alerts back on in your settings.')
    expect(copy.failed).toContain('turn artist alerts off in your settings')
  })

  it('says plainly that the weekly email was turned off, and how to turn it back on', () => {
    const copy = unsubscribeCopy('weekly')
    expect(copy.heading).toBe('Weekly email')
    expect(copy.done).toBe('You\'re unsubscribed from the weekly email. You can turn it back on in your settings.')
  })

  it('keeps to plain copy', () => {
    for (const kind of ['weekly', 'artist-alerts'] as const) {
      const text = Object.values(unsubscribeCopy(kind)).join(' ')
      expect(text).not.toContain('!')
      expect(text).not.toMatch(/region/i)
    }
  })
})
