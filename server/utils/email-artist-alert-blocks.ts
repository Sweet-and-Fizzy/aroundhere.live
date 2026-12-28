/**
 * Wording for the artist alert email. Kept out of email.ts so it can be tested
 * without constructing the Resend client.
 */

// Text as compared: one form for each letter, no accents, lower case
function fold(text: string): string {
  return text.normalize('NFKC').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
}

// Words as compared: folded, no punctuation, no "the"
function words(text: string): string[] {
  return fold(text)
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(word => word && word !== 'the')
}

// Words that only join acts on a bill ("w" is what is left of "w/"). Signs
// such as & + , / are already gone by the time words are compared.
const JOINING = new Set(['and', 'with', 'w'])

function inSentence(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
}

/**
 * The line under a show saying which of its acts the person follows. Left out
 * when the title is nothing but those artists, since it would only repeat it.
 * On a bill of several acts, or under a title that does not name the artist,
 * it says who the alert is for.
 */
export function artistAlertFollowLine(title: string, matchedArtists: string[]): string {
  // One artist followed under two records is named once
  const seen = new Set<string>()
  const artists = matchedArtists.filter((artist) => {
    const key = words(artist).join(' ') || fold(artist).trim()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (artists.length === 0) return ''

  let allNamed = true

  // A name that is only signs, or only "the", has no words to compare: it is
  // looked for in the title as it is written. It leaves no words behind.
  const written = fold(title)
  for (const artist of artists.filter(artist => words(artist).length === 0)) {
    if (!written.includes(fold(artist).trim())) allNamed = false
  }

  // Take each followed artist's name out of the title; anything left over is
  // another act or other wording
  let rest = ` ${words(title).join(' ')} `
  for (const artist of artists.filter(artist => words(artist).length > 0)) {
    const name = ` ${words(artist).join(' ')} `
    if (rest.includes(name)) {
      rest = rest.replace(name, '  ')
    } else {
      allNamed = false
    }
  }
  const leftOver = rest.split(' ').filter(word => word && !JOINING.has(word))
  if (allNamed && leftOver.length === 0) return ''

  return `You follow ${inSentence(artists)}`
}

/** The opening line: how many new shows, whether one artist or several is behind them, and whether the account follows one area or several. */
export function artistAlertIntro(showCount: number, artistCount: number, severalAreas = false): string {
  const shows = showCount === 1 ? 'a new show' : `${showCount} new shows`
  const several = artistCount > 1 || (artistCount === 0 && showCount > 1)
  return `${several ? 'Artists you follow have' : 'An artist you follow has'} ${shows} in your ${severalAreas ? 'areas' : 'area'}.`
}
