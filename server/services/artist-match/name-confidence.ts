// Below the matcher's auto-match threshold (0.9), so anything short of the same
// name goes to review: "Jenn" is not JENNIE and "12)" is not D12
const MAX_FUZZY_CONFIDENCE = 0.89

const normalize = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

// "The Suitcase Junket" and "Kathleen Parks Band" are the same acts as
// "Suitcase Junket" and "Kathleen Parks"
const coreName = (normalized: string) =>
  normalized.replace(/^the (?=.)/, '').replace(/(?<=. )(band|duo|trio|quartet|quintet)$/, '').trim()

/** How likely two names are the same artist, 0-1. Only the same name reaches 0.9. */
export function nameConfidence(ourName: string, spotifyName: string): number {
  const a = normalize(ourName)
  const b = normalize(spotifyName)
  if (!a || !b) return 0
  if (a === b) return 1

  if (coreName(a) === coreName(b)) return 0.95

  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length)
    return Math.min(MAX_FUZZY_CONFIDENCE, 0.8 + ratio * 0.15)
  }

  const similarity = 1 - levenshteinDistance(a, b) / Math.max(a.length, b.length)
  return Math.min(MAX_FUZZY_CONFIDENCE, Math.max(0, similarity))
}

function levenshteinDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    previous = current
  }
  return previous[b.length]!
}

/** Words in a name, ignoring a leading "The" and a trailing "Band": "The Omega" is one word. */
export function nameWordCount(name: string): number {
  const core = coreName(normalize(name))
  return core ? core.split(' ').length : 0
}
