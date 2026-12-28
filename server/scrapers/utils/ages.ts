import type { AgeRestriction } from '../types'

const AGE_TO_ENTER: Record<string, AgeRestriction> = {
  16: 'SIXTEEN_PLUS',
  18: 'EIGHTEEN_PLUS',
  21: 'TWENTY_ONE_PLUS',
}

/** The age to get in, from a venue's wording. Undefined when it gives none we have a value for. */
export function parseAge(age: string | null | undefined): AgeRestriction | undefined {
  if (!age) return undefined
  // "All Ages to Enter, 21 & Over to Drink" lets everyone in
  // but "Not all ages" and "All ages until 9pm, 21+ after" do not
  if (/(?<!\bnot (?:an? )?)\ball ages\b(?!\s+(?:until|till|before)\b)/i.test(age)) return 'ALL_AGES'
  // The first age is the one to get in: "16+ (21+ to drink)". 12+ has no
  // matching value; the venue default applies.
  const first = age.replace(/\bunder\s*\d+/gi, '').match(/\b(16|18|21)\b/)?.[1]
  return first ? AGE_TO_ENTER[first] : undefined
}

// Not "$18 + fees", "Dec 18 & up" or "under 18 and over 65"
const STATED_AGE = /\ball ages\b|(?<!\$\s*|\bunder\s+|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)\b(?:16|18|21)\s*(?:\+|(?:and|&)\s*(?:over|up|older)\b)/gi
// "Not an all ages show", "All ages welcome before 9pm", "all ages matinee"
const NOT_FOR_ALL = /\bnot (?:an? )?all ages\b|\ball ages\b(?:\s+\w+){0,3}\s+(?:until|till|before)\b|\ball ages matinee\b/gi
const NO_ONE_UNDER = /\b(?:no ?(?:one|body)|no (?:people|persons?|guests?|patrons?))\s+under\s+(?:the age of\s+)?(16|18|21)\b/gi

/** The age to get in, from running text, where a bare "18" may be anything. */
export function statedAge(text: string): AgeRestriction | undefined {
  const plain = text.replace(/\s+/g, ' ').replace(NO_ONE_UNDER, '$1+').replace(NOT_FOR_ALL, ' ')
  return parseAge((plain.match(STATED_AGE) ?? []).join(', '))
}

const AGE_OR_DAY = /\b(?:all ages|16|18|21|(?:sun|mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur)(?:days?)?)\b/gi
// "Thursday-Saturday", "weekends": more days than are named
const SPAN_OF_DAYS = /\bweek(?:end|day|night)s?\b|day\s*(?:-|–|to|through|thru)\s*[a-z]+day/i
const STRICTEST_FIRST: AgeRestriction[] = ['TWENTY_ONE_PLUS', 'EIGHTEEN_PLUS', 'SIXTEEN_PLUS', 'ALL_AGES']

/**
 * As parseAge, for wording that may change by day: "18+ Fridays and 21+
 * Saturdays". `weekday` is the English name of the show's day at the venue.
 * When it is not clear which age is for that day, the strictest one given.
 */
export function parseAgeOnDay(text: string, weekday: string): AgeRestriction | undefined {
  const words = [...text.matchAll(AGE_OR_DAY)].map(([word]) => word.toLowerCase())
  const isAge = (word: string) => word === 'all ages' || /^\d/.test(word)
  if (words.every(isAge) && !SPAN_OF_DAYS.test(text)) return parseAge(text)

  if (!SPAN_OF_DAYS.test(text)) {
    // A day belongs to the age before it, or after it when the days come first
    const inOrder = isAge(words[0]!) ? words : [...words].reverse()
    const day = weekday.slice(0, 3).toLowerCase()
    let age: string | undefined
    for (const word of inOrder) {
      if (isAge(word)) age = word
      else if (word.startsWith(day)) return parseAge(age)
    }
  }
  const given = words.filter(isAge).map(parseAge)
  return STRICTEST_FIRST.find(age => given.includes(age))
}
