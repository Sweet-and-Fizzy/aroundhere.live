import { describe, it, expect, vi } from 'vitest'
import {
  describeRun,
  firstEmailIntro,
  interestsNoteText,
  pauseBetweenSends,
  renderFirstEmailIntro,
  weeklyEmailBlocks,
  weeklyRecipientWhere,
  pickDetailLine,
} from '../email-weekly-blocks'

const base = 'https://x.test'

describe('first email intro', () => {
  it('names the region', () => {
    expect(firstEmailIntro('Western MA')).toContain('live music listings for Western MA, plus picks')
  })

  it('falls back to picks wording without a region', () => {
    expect(firstEmailIntro(null)).toContain('live music picks based on what you like')
  })

  it('renders as HTML', () => {
    expect(renderFirstEmailIntro('Western MA')).toContain('Welcome to your AroundHere weekly roundup.')
  })

  it('writes the area name safely into the HTML, and leaves the plain text as it is', () => {
    expect(renderFirstEmailIntro('Rock & <Roll>')).toContain('listings for Rock &amp; &lt;Roll&gt;, plus picks')
    expect(firstEmailIntro('Rock & <Roll>')).toContain('listings for Rock & <Roll>, plus picks')
  })
})

describe('weeklyRecipientWhere', () => {
  const usable = { isActive: true, isPublic: true, slug: { not: 'other' } }

  it('takes confirmed or previously emailed addresses that are due the weekly email or the request to choose an area', () => {
    expect(weeklyRecipientWhere(new Date('2026-11-11T13:00:00Z'))).toEqual({
      enableRecommendations: true,
      isActive: true,
      AND: [
        { OR: [{ emailVerified: true }, { lastRecommendationSent: { not: null } }] },
        {
          OR: [
            // An area, and outside the cooldown: the weekly email
            {
              region: usable,
              OR: [{ lastRecommendationSent: null }, { lastRecommendationSent: { lt: new Date('2026-11-05T13:00:00Z') } }],
            },
            // No usable area, and not yet asked: the request to choose one
            {
              areaPromptSentAt: null,
              OR: [{ regionId: null }, { region: { isNot: usable } }],
            },
          ],
        },
      ],
    })
  })
})

describe('pauseBetweenSends', () => {
  it('waits long enough to stay under the send rate limit', async () => {
    vi.useFakeTimers()
    let done = false
    void pauseBetweenSends().then(() => { done = true })

    await vi.advanceTimersByTimeAsync(599)
    expect(done).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
    vi.useRealTimers()
  })
})

describe('describeRun', () => {
  it('describes a run with no region', () => {
    expect(describeRun({ hasTaste: true, ranked: 0, region: null, listings: 0 }))
      .toBe('taste=yes ranked=0 region=none listings=0')
  })

  it("names the account's area", () => {
    const region = { id: 'r', name: 'Western MA', timezone: 'America/New_York' }
    expect(describeRun({ hasTaste: false, ranked: 0, region, listings: 96 }))
      .toBe('taste=no ranked=0 region=Western MA listings=96')
  })
})

describe('weeklyEmailBlocks', () => {
  it('invites users without a taste profile', () => {
    expect(weeklyEmailBlocks({ areaName: 'Western MA', hasTasteProfile: false }, true, base).interestsNote).toContain("Tell us what you're into")
  })

  it('offers an update to users with a taste profile', () => {
    expect(weeklyEmailBlocks({ areaName: 'Western MA', hasTasteProfile: true }, true, base).interestsNote).toContain('Update your interests')
  })

  it('links the plain text interests note', () => {
    expect(interestsNoteText(false, base)).toContain('https://x.test/account/likes')
  })

  it('gives a returning user no intro', () => {
    expect(weeklyEmailBlocks({ isFirstEmail: false, areaName: 'Western MA', hasTasteProfile: true }, true, base).intro).toBe('')
  })

  it('names the area in the first email', () => {
    const { intro } = weeklyEmailBlocks({ isFirstEmail: true, areaName: 'Western MA', hasTasteProfile: true }, true, base)
    expect(intro).toContain('live music listings for Western MA')
  })

  it('leaves the area out of the intro when there are no listings', () => {
    const { intro } = weeklyEmailBlocks({ isFirstEmail: true, areaName: 'Western MA', hasTasteProfile: true }, false, base)
    expect(intro).toContain('live music picks based on what you like')
  })
})

describe('pickDetailLine', () => {
  it('uses the note when there is one, so the text email does not say the same thing twice', () => {
    expect(pickDetailLine('Four songwriters in the round.', 'Four songwriters trade songs at this seated show.')).toBe('Four songwriters in the round.')
  })

  it('falls back to the event summary when there is no note', () => {
    expect(pickDetailLine('', 'A seated show.')).toBe('A seated show.')
    expect(pickDetailLine(undefined, null)).toBe('')
  })
})
