import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { peekIntent } from '../peekIntent'

describe('waiting for the pointer to settle before previewing a row', () => {
  let shown: Array<string | null>
  let peek: ReturnType<typeof peekIntent<string>>

  beforeEach(() => {
    vi.useFakeTimers()
    shown = []
    peek = peekIntent<string>({ firstDelay: 300, switchDelay: 150, onChange: v => shown.push(v) })
  })
  afterEach(() => {
    peek.stop()
    vi.useRealTimers()
  })

  it('shows a row only after the pointer rests on it', () => {
    peek.want('a')
    vi.advanceTimersByTime(299)
    expect(shown).toEqual([])
    vi.advanceTimersByTime(1)
    expect(shown).toEqual(['a'])
  })

  it('shows nothing for rows the pointer passes over quickly', () => {
    peek.want('a')
    vi.advanceTimersByTime(100)
    peek.want('b')
    vi.advanceTimersByTime(100)
    peek.want('c')
    vi.advanceTimersByTime(300)
    expect(shown).toEqual(['c'])
  })

  it('switches sooner once a preview is open, but still not for rows passed over', () => {
    peek.want('a')
    vi.advanceTimersByTime(300)
    peek.want('b')
    vi.advanceTimersByTime(80)
    peek.want('c')
    vi.advanceTimersByTime(150)
    expect(shown).toEqual(['a', 'c'])
  })

  it('hides at once when the pointer leaves the list, and forgets a row it was waiting on', () => {
    peek.want('a')
    vi.advanceTimersByTime(300)
    peek.want('b')
    peek.want(null)
    vi.advanceTimersByTime(500)
    expect(shown).toEqual(['a', null])
  })

  it('keeps the open preview when the pointer comes back to its row', () => {
    peek.want('a')
    vi.advanceTimersByTime(300)
    peek.want('b')
    vi.advanceTimersByTime(50)
    peek.want('a')
    vi.advanceTimersByTime(500)
    expect(shown).toEqual(['a'])
  })

  it('waits the full time again after the preview was hidden', () => {
    peek.want('a')
    vi.advanceTimersByTime(300)
    peek.want(null)
    peek.want('b')
    vi.advanceTimersByTime(150)
    expect(shown).toEqual(['a', null])
    vi.advanceTimersByTime(150)
    expect(shown).toEqual(['a', null, 'b'])
  })
})
