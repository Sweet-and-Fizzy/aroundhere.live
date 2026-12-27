// What the artist page says and lists, kept apart from the page so it can be tested.

interface ShowArea { id: string; name: string }
interface Show { venue?: { region?: ShowArea | null } | null }

const shows = (n: number) => `${n} ${n === 1 ? 'show' : 'shows'}`

/** "3 shows coming up around Pioneer Valley", or without the area when the visitor has none */
export function showsHeading(count: number, areaName: string | null): string {
  const counted = count === 0 ? 'No shows' : shows(count)
  return areaName ? `${counted} coming up around ${areaName}` : `${counted} coming up`
}

export function elsewhereLine(count: number): string {
  return `${count} more ${count === 1 ? 'show' : 'shows'} in other areas`
}

/**
 * The visitor's area's shows, and the rest apart with their areas' names in
 * the order they come. A show with no venue or area stays with the area's,
 * and with no area every show does.
 */
export function splitShowsByArea<E extends Show>(events: E[], areaId: string | null): { near: E[]; elsewhere: E[]; elsewhereAreas: string[] } {
  if (!areaId) return { near: events, elsewhere: [], elsewhereAreas: [] }
  const near: E[] = []
  const elsewhere: E[] = []
  const areas = new Set<string>()
  for (const e of events) {
    const region = e.venue?.region
    if (!region || region.id === areaId) near.push(e)
    else {
      elsewhere.push(e)
      areas.add(region.name)
    }
  }
  return { near, elsewhere, elsewhereAreas: [...areas] }
}

/** Up to five genres, as labelled, without repeats, the line starting with a capital */
export function artistFacts(genres: string[]): string {
  const seen = new Set<string>()
  const kept: string[] = []
  for (const g of genres.map(g => g.trim())) {
    if (!g || seen.has(g.toLowerCase())) continue
    seen.add(g.toLowerCase())
    kept.push(g)
    if (kept.length === 5) break
  }
  const line = kept.join(', ')
  return line.charAt(0).toUpperCase() + line.slice(1)
}

const SOCIAL: [key: string, label: string][] = [
  ['bandcamp', 'Bandcamp'],
  ['instagram', 'Instagram'],
  ['facebook', 'Facebook'],
  ['youtube', 'YouTube'],
  ['soundcloud', 'SoundCloud'],
  ['tiktok', 'TikTok'],
  ['twitter', 'X'],
]

const isWebAddress = (url: unknown): url is string => typeof url === 'string' && /^https?:\/\//i.test(url.trim())

/** The artist's links as buttons: Spotify, their social pages, then their website */
export function artistLinks(artist: { spotifyId: string | null; website: string | null; socialLinks: Record<string, unknown> | null }): { label: string; url: string }[] {
  const links: { label: string; url: string }[] = []
  if (artist.spotifyId) links.push({ label: 'Spotify', url: `https://open.spotify.com/artist/${encodeURIComponent(artist.spotifyId)}` })
  for (const [key, label] of SOCIAL) {
    const url = artist.socialLinks?.[key]
    if (isWebAddress(url)) links.push({ label, url: url.trim() })
  }
  if (isWebAddress(artist.website)) links.push({ label: 'Website', url: artist.website.trim() })
  return links
}
