/**
 * The artist that pressing Enter means: the one with exactly the name typed.
 * The list can still be from an earlier search, so its first is not a safe guess.
 */
export function artistNamed<T extends { name: string }>(found: T[], typed: string): T | undefined {
  const name = typed.trim().toLowerCase()
  return found.find(artist => artist.name.toLowerCase() === name)
}
