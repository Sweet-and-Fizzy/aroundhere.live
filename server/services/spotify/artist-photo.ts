// An artist's photo from Spotify. Only the address is stored: Spotify's terms
// do not allow copying their images, so pages load them from Spotify's servers.
import type { SpotifyImage } from './types'

/** Wide enough for the page's square frame on a sharp screen */
const WANTED_WIDTH = 600

/** The smallest image at least 600 wide, else the largest there is */
export function pickArtistPhoto(images: SpotifyImage[] | null | undefined): string | null {
  const usable = (images ?? []).filter(i => i.url)
  if (usable.length === 0) return null
  const bySize = [...usable].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (bySize.find(i => (i.width ?? 0) >= WANTED_WIDTH) ?? bySize[bySize.length - 1]!).url
}

/** Written whenever a match is set or removed, so the nightly step fetches the new artist's photo first */
export const PHOTO_FIELDS_CLEARED = {
  spotifyPhotoUrl: null,
  spotifyPhotoFor: null,
  spotifyPhotoFetchedAt: null,
} as const
