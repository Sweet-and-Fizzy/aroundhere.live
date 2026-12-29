/**
 * Areas busy enough to crowd every other one out of the site-wide Spotify
 * playlist, by slug. Each is to have a playlist of its own instead.
 */
const LEFT_OUT = ['boston', 'cambridge-and-somerville', 'manhattan', 'brooklyn']

export const leftOutOfMainPlaylist = (): string[] => [...LEFT_OUT]

/** What to tell someone whose area is left out and has no playlist yet, when they get the main one. */
export function noPlaylistYet(area: { id: string, name: string, slug: string } | null, shown: { regionId: string | null } | null | undefined): string | undefined {
  if (!area || !shown || shown.regionId !== null || !LEFT_OUT.includes(area.slug)) return undefined
  return `There's no playlist for ${area.name} yet. This one covers our other areas.`
}
