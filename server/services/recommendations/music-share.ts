interface Pick { event: { isMusic?: boolean | null } }

const isOther = (pick: Pick) => pick.event.isMusic === false

/** The fewest and most places of `max` for events that are not music, given what there is to choose from. */
export function placesForOtherKinds(available: Pick[], max: number): { least: number; most: number } {
  const others = available.filter(isOther).length
  const music = available.length - others
  return {
    // A kind someone chose scores below music that also matches their genres
    // and artists, so in a busy week it would never appear without its own places
    least: Math.min(others, Math.floor(max / 3)),
    // A weekly trivia night should not crowd the music out, unless there is too little
    most: Math.min(others, Math.max(1, Math.floor(max / 2), max - music)),
  }
}

/**
 * The best `max` of a list in order, with a fair share of music and of the
 * other kinds a person chose. `available` is what the list was chosen from,
 * when that was longer.
 */
export function withMusicShare<T extends Pick>(picks: T[], max: number, available: Pick[] = picks): T[] {
  const { least, most } = placesForOtherKinds(available, max)
  const natural = picks.slice(0, max).filter(isOther).length
  const otherPlaces = Math.min(most, Math.max(least, natural), picks.filter(isOther).length)
  let others = 0
  let music = 0
  return picks.filter(pick => isOther(pick) ? ++others <= otherPlaces : ++music <= max - otherPlaces)
}
