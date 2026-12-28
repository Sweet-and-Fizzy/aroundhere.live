/** The kinds of mail an unsubscribe link can turn off. */
export const UNSUBSCRIBE_KINDS = ['weekly', 'artist-alerts'] as const
export type UnsubscribeKind = (typeof UNSUBSCRIBE_KINDS)[number]

/**
 * Which kind of mail a link says it is for, so the page can ask the right
 * question. Only the server decides whether the link is genuine. A link with no
 * kind in it comes from a weekly email.
 */
export function unsubscribeKindOf(token: unknown): UnsubscribeKind {
  const parts = typeof token === 'string' ? token.split('.') : []
  return parts.length === 3 && parts[1] === 'artist-alerts' ? 'artist-alerts' : 'weekly'
}

export function unsubscribeCopy(kind: UnsubscribeKind): { heading: string; ask: string; done: string; failed: string } {
  if (kind === 'artist-alerts') {
    return {
      heading: 'Artist alerts',
      ask: 'Stop getting emails when artists you follow have new shows in your area?',
      done: 'Artist alerts are off. You still follow the same artists. You can turn alerts back on in your account.',
      failed: 'That link didn\'t work. You can turn artist alerts off in your account instead.',
    }
  }
  return {
    heading: 'Weekly email',
    ask: 'Stop getting the AroundHere.live weekly email?',
    done: 'You\'re unsubscribed from the weekly email. You can turn it back on in your account.',
    failed: 'That link didn\'t work. You can turn the weekly email off in your account instead.',
  }
}
