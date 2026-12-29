/**
 * Artists waiting to be matched, the one with the soonest show first. The nightly
 * jobs take a limited number, and with several cities the oldest first would leave
 * new artists waiting until after their show.
 *
 * Artists tried before stay at the end, in the order given, so ones that keep
 * failing do not hold up the rest.
 */
export function soonestShowFirst<T extends { eventArtists: { event: { startsAt: Date } }[] }>(
  artists: T[],
  triedBefore: (artist: T) => boolean,
): T[] {
  const waiting = artists.filter(artist => !triedBefore(artist)).map(artist => ({
    artist,
    soonest: Math.min(...artist.eventArtists.map(({ event }) => event.startsAt.getTime())),
  }))
  // Two with no show listed are both Infinity, whose difference is not a number
  waiting.sort((a, b) => a.soonest === b.soonest ? 0 : a.soonest - b.soonest)
  return [...waiting.map(({ artist }) => artist), ...artists.filter(triedBefore)]
}
