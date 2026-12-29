/**
 * MusicBrainz Artist Matcher Service
 *
 * The nightly job: decides a MusicBrainz match for pending artists from the
 * name alone, and looks again at matches made under the older, looser name
 * scoring. Details (tags, bio, links) are copied onto the artist only for an
 * approved match.
 */

import { Prisma, type MusicBrainzMatchStatus } from '@prisma/client'
import { prisma } from '../../utils/prisma'
import { musicBrainzService, MusicBrainzUnavailableError, type MusicBrainzArtistData } from './index'
import { decideMusicBrainzMatch, musicBrainzNameConfidence, SAME_NAME, type MusicBrainzDecision } from '../artist-match/musicbrainz-rules'
import { soonestShowFirst } from '../artist-match/soonest-show'

// Each artist is one to three requests at about one a second, so this is some ten minutes
export const NIGHTLY_LIMIT = 150
// Three artists in a row that MusicBrainz could not answer for, after its retries, is an outage
const UNAVAILABLE_BEFORE_STOPPING = 3
// The run starts at 05:30 and should be out of the way of the 06:00 playlist sync even on a
// night when most requests need their retries
const TIME_LIMIT_MS = 25 * 60_000

export interface MatchResult {
  artistId: string
  artistName: string
  status: MusicBrainzMatchStatus
  musicbrainzId?: string
  confidence?: number
  tagsCount?: number
  error?: string
  unavailable?: boolean    // MusicBrainz stayed busy; nothing was written
  written?: boolean        // False when the artist had changed since the run read it, so nothing was saved
  recheck?: 'kept' | 'toReview' | 'inReview' | 'verified'
  spotifyQueued?: boolean  // The Spotify match was queued for another look
}

export interface MatchJobResult {
  processed: number        // Pending artists tried
  autoMatched: number
  needsReview: number
  noMatch: number
  errors: number
  rechecked: number        // Existing matches looked at again
  recheckKept: number      // Automatic matches that stand
  recheckToReview: number  // Automatic matches moved to review
  spotifyQueued: number    // Spotify matches queued for another look because MusicBrainz links to a different artist
  stoppedEarly: boolean    // MusicBrainz stayed busy, so the rest wait for the next run
  outOfTime: boolean       // The run took too long, so the rest wait for the next run
  results: MatchResult[]
}

interface PendingArtist {
  id: string
  name: string
  musicbrainzId: string | null
}

interface MatchedArtist {
  id: string
  name: string
  musicbrainzId: string | null
  musicbrainzMatchStatus: MusicBrainzMatchStatus
  musicbrainzSpotifyId: string | null
}

/**
 * Oldest first. An artist whose last lookup failed has that attempt dated in
 * `musicbrainzFetchedAt`, which puts it behind the artists not yet tried, so
 * artists that fail every night cannot hold up the rest or stop each run.
 */
const QUEUE_ORDER = [{ musicbrainzFetchedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }] as const satisfies Prisma.ArtistOrderByWithRelationInput[]

const MUSIC_EVENT = (): Prisma.EventWhereInput => ({ isMusic: true })
const UPCOMING_MUSIC_EVENT = (): Prisma.EventWhereInput => ({ isMusic: true, isCancelled: false, startsAt: { gte: new Date() } })

/**
 * Pending artists with a music event, oldest first. Comedians, authors and
 * others at non-music events aren't in MusicBrainz.
 */
function findPending(take: number, event: Prisma.EventWhereInput, excludeIds: string[]): Promise<PendingArtist[]> {
  return prisma.artist.findMany({
    where: {
      musicbrainzMatchStatus: 'PENDING',
      id: { notIn: excludeIds },
      eventArtists: { some: { event } },
    },
    take,
    orderBy: [...QUEUE_ORDER],
    select: { id: true, name: true, musicbrainzId: true },
  })
}

/** Pending artists with a music event coming up, the ones playing soonest first. */
async function findPendingPlayingSoonest(take: number): Promise<PendingArtist[]> {
  const event = UPCOMING_MUSIC_EVENT()
  const artists = await prisma.artist.findMany({
    where: { musicbrainzMatchStatus: 'PENDING', eventArtists: { some: { event } } },
    orderBy: [...QUEUE_ORDER],
    select: {
      id: true, name: true, musicbrainzId: true, musicbrainzFetchedAt: true,
      eventArtists: { where: { event }, select: { event: { select: { startsAt: true } } } },
    },
  })
  return soonestShowFirst(artists, artist => artist.musicbrainzFetchedAt !== null).slice(0, take)
}

// Automatic matches first: they are the ones the Spotify matcher leans on once checked
const RECHECK_ORDER: MusicBrainzMatchStatus[] = ['AUTO_MATCHED', 'VERIFIED', 'NEEDS_REVIEW']

/** Matches made before the current name rules, which have not been looked at since. */
async function findUnchecked(take: number, where: Prisma.ArtistWhereInput, excludeIds: string[]): Promise<MatchedArtist[]> {
  const found: MatchedArtist[] = []
  for (const status of RECHECK_ORDER) {
    if (found.length >= take) break
    found.push(...await prisma.artist.findMany({
      where: {
        ...where,
        musicbrainzMatchStatus: status,
        musicbrainzMatchCheckedAt: null,
        musicbrainzId: { not: null },
        id: { notIn: excludeIds },
      },
      take: take - found.length,
      orderBy: [...QUEUE_ORDER],
      select: { id: true, name: true, musicbrainzId: true, musicbrainzMatchStatus: true, musicbrainzSpotifyId: true },
    }))
  }
  return found
}

/**
 * The nightly job, `limit` artists in all: pending artists playing soon, soonest first,
 * then existing matches of artists playing soon, then the backlog of each.
 */
export async function matchPendingArtists(limit = NIGHTLY_LIMIT): Promise<MatchJobResult> {
  const result: MatchJobResult = {
    processed: 0,
    autoMatched: 0,
    needsReview: 0,
    noMatch: 0,
    errors: 0,
    rechecked: 0,
    recheckKept: 0,
    recheckToReview: 0,
    spotifyQueued: 0,
    stoppedEarly: false,
    outOfTime: false,
    results: [],
  }
  const started: string[] = []
  let unavailableInARow = 0
  const deadline = Date.now() + TIME_LIMIT_MS
  /** How many more artists may be started */
  const room = () => (result.stoppedEarly || result.outOfTime ? 0 : limit - started.length)

  const work = async <T extends { id: string }>(artists: T[], one: (artist: T) => Promise<MatchResult>, pending: boolean) => {
    for (const artist of artists) {
      if (room() <= 0) return
      if (Date.now() >= deadline) {
        result.outOfTime = true
        return
      }
      started.push(artist.id)
      const outcome = await one(artist)

      unavailableInARow = outcome.unavailable ? unavailableInARow + 1 : 0
      if (unavailableInARow >= UNAVAILABLE_BEFORE_STOPPING) result.stoppedEarly = true

      // A person settled this artist while the run was working: their decision stands
      if (outcome.written === false) continue
      result.results.push(outcome)
      if (outcome.error) result.errors++
      if (outcome.spotifyQueued) result.spotifyQueued++

      if (pending) {
        result.processed++
        if (outcome.error) continue
        if (outcome.status === 'AUTO_MATCHED') result.autoMatched++
        if (outcome.status === 'NEEDS_REVIEW') result.needsReview++
        if (outcome.status === 'NO_MATCH') result.noMatch++
      } else if (outcome.recheck) {
        result.rechecked++
        if (outcome.recheck === 'kept') result.recheckKept++
        if (outcome.recheck === 'toReview') result.recheckToReview++
      }
    }
  }
  const match = (artists: PendingArtist[]) => work(artists, a => matchSingleArtist(a.id, a.name, a.musicbrainzId), true)
  const recheck = (artists: MatchedArtist[]) => work(artists, recheckSingleArtist, false)
  const playingSoon = { eventArtists: { some: { event: UPCOMING_MUSIC_EVENT() } } }

  if (room() > 0) await match(await findPendingPlayingSoonest(room()))
  if (room() > 0) await recheck(await findUnchecked(room(), playingSoon, started))
  if (room() > 0) await match(await findPending(room(), MUSIC_EVENT(), started))
  if (room() > 0) await recheck(await findUnchecked(room(), {}, started))

  return result
}

function socialLinksOf(data: MusicBrainzArtistData): Record<string, string> {
  const links: Record<string, string> = {}
  if (data.socialLinks.instagram) links.instagram = data.socialLinks.instagram
  if (data.socialLinks.facebook) links.facebook = data.socialLinks.facebook
  if (data.socialLinks.twitter) links.twitter = data.socialLinks.twitter
  if (data.socialLinks.youtube) links.youtube = data.socialLinks.youtube
  if (data.socialLinks.tiktok) links.tiktok = data.socialLinks.tiktok
  if (data.urls.bandcamp) links.bandcamp = data.urls.bandcamp
  if (data.urls.soundcloud) links.soundcloud = data.urls.soundcloud
  return links
}

/**
 * What an approved match copies onto the artist. Only this matcher writes an
 * artist's `website` and `socialLinks`, so both are replaced whole, and
 * nothing is left over from an earlier match.
 */
async function copiedDetails(data: MusicBrainzArtistData) {
  // Fails quietly: a match without a bio is still a match
  const description = data.urls.wikidata ? await musicBrainzService.fetchWikipediaDescription(data.urls.wikidata) : null
  const links = socialLinksOf(data)
  return {
    musicbrainzTags: data.tags,
    musicbrainzDescription: description || null,
    musicbrainzRelatedIds: data.relatedArtistIds,
    musicbrainzFetchedAt: new Date(),
    website: data.urls.official ?? null,
    socialLinks: Object.keys(links).length > 0 ? links : Prisma.DbNull,
  }
}

/** For a match that is not approved: nothing an earlier match copied is kept. */
const NO_DETAILS = () => ({
  musicbrainzTags: [],
  musicbrainzDescription: null,
  musicbrainzRelatedIds: [],
  musicbrainzFetchedAt: null,
  website: null,
  socialLinks: Prisma.DbNull,
})

/**
 * The entry's Spotify link, unless other MusicBrainz artists share the name.
 * A match made without checking for that may be to the wrong one of them, so
 * its link proves nothing about which Spotify artist is ours. Costs a search,
 * and only when there is a link to vouch for.
 */
async function linkIfNameUnshared(artistName: string, data: MusicBrainzArtistData): Promise<{ link: string | null; sharing: number }> {
  if (!data.spotifyId) return { link: null, sharing: 0 }
  const found = await musicBrainzService.searchArtist(artistName)
  const sharing = found.filter(a => a.id !== data.id && musicBrainzNameConfidence(artistName, a.name) >= SAME_NAME).length
  return { link: sharing > 0 ? null : data.spotifyId, sharing }
}

const sharedNote = (sharing: number) =>
  sharing > 0 ? ` ${sharing} other MusicBrainz ${sharing === 1 ? 'artist shares' : 'artists share'} the name, so its Spotify link is not used.` : ''

/**
 * When an approved MusicBrainz match links to a Spotify artist other than the
 * one we matched automatically, have the Spotify matcher look once more. Only
 * when the link is new or has changed: `linkBefore` is the one saved until
 * now. A Spotify match a person verified is never queued.
 */
async function queueSpotifyRecheck(artistId: string, link: string | null, linkBefore: string | null): Promise<boolean> {
  if (!link || link === linkBefore) return false
  const { count } = await prisma.artist.updateMany({
    where: {
      id: artistId,
      spotifyMatchStatus: 'AUTO_MATCHED',
      spotifyId: { not: link },
      spotifyMatchCheckedAt: { not: null },
    },
    data: { spotifyMatchCheckedAt: null },
  })
  return count > 0
}

/**
 * A lookup that failed. Nothing about the match is written, so the artist is
 * tried again on a later run. The attempt is dated so the artist goes behind
 * those not yet tried, whether the failure was its own (a request MusicBrainz
 * refuses) or MusicBrainz was out of reach: an artist whose request always
 * times out looks the same as an outage. `asRead` limits this to an artist
 * still pending or not yet re-checked, so a settled match keeps its date.
 */
async function failed(artistId: string, artistName: string, status: MusicBrainzMatchStatus, asRead: Prisma.ArtistWhereInput, err: unknown): Promise<MatchResult> {
  await prisma.artist.updateMany({ where: asRead, data: { musicbrainzFetchedAt: new Date() } })
    .catch(e => console.error(`Failed to date the attempt for ${artistName}:`, e))
  return {
    artistId,
    artistName,
    status,
    error: err instanceof Error ? err.message : 'Unknown error',
    unavailable: err instanceof MusicBrainzUnavailableError,
  }
}

/**
 * Decide and save the MusicBrainz match for one pending artist. For an artist
 * that already carries a MusicBrainz ID, that entry is looked at instead of
 * searching, and is held to the same name rule: the ID may be a candidate
 * nobody approved.
 */
export async function matchSingleArtist(
  artistId: string,
  artistName: string,
  existingMbid?: string | null
): Promise<MatchResult> {
  // Only while still pending: a person may have settled the artist since the run read its list
  const stillPending = { id: artistId, musicbrainzMatchStatus: 'PENDING' } as const
  const save = async (data: Prisma.ArtistUpdateManyMutationInput) =>
    (await prisma.artist.updateMany({ where: stillPending, data })).count > 0

  try {
    const given = existingMbid ? await musicBrainzService.fetchArtistData(existingMbid) : null
    const decision = given
      ? decideOnGivenEntry(artistName, given)
      : decideMusicBrainzMatch(artistName, await musicBrainzService.searchArtist(artistName))
    const { status, candidate } = decision
    let { note } = decision
    const looked = {
      musicbrainzMatchStatus: status,
      musicbrainzMatchConfidence: candidate?.confidence ?? 0,
      musicbrainzMatchNote: note,
      musicbrainzMatchCheckedAt: new Date(),
    }

    if (status === 'NO_MATCH' || !candidate) {
      const written = await save({ ...looked, ...NO_DETAILS(), musicbrainzId: null, musicbrainzName: null, musicbrainzSpotifyId: null })
      return { artistId, artistName, status: 'NO_MATCH', written }
    }

    if (status === 'NEEDS_REVIEW') {
      // No details and no Spotify link: neither is used until a person approves the match
      const written = await save({ ...looked, ...NO_DETAILS(), musicbrainzId: candidate.id, musicbrainzName: candidate.name, musicbrainzSpotifyId: null })
      return { artistId, artistName, status, musicbrainzId: candidate.id, confidence: candidate.confidence, written }
    }

    const data = given ?? await musicBrainzService.fetchArtistData(candidate.id)
    if (!data) throw new Error(`MusicBrainz has no entry ${candidate.id}`)

    // A search already showed nobody shares the name, except for an entry taken by its ID
    const { link, sharing } = given ? await linkIfNameUnshared(artistName, data) : { link: data.spotifyId, sharing: 0 }
    note += sharedNote(sharing)

    const written = await save({
      ...looked,
      musicbrainzMatchNote: note,
      ...await copiedDetails(data),
      musicbrainzId: data.id,
      musicbrainzName: data.name,
      musicbrainzSpotifyId: link,
    })
    const spotifyQueued = written && await queueSpotifyRecheck(artistId, link, null)

    return { artistId, artistName, status, musicbrainzId: data.id, confidence: candidate.confidence, tagsCount: data.tags.length, written, spotifyQueued }
  } catch (err) {
    console.error(`Error matching artist ${artistName}:`, err)
    return failed(artistId, artistName, 'PENDING', stillPending, err)
  }
}

/** The name rule for an entry the artist already points at, where there is nobody else to compare. */
function decideOnGivenEntry(artistName: string, given: MusicBrainzArtistData): MusicBrainzDecision {
  const candidate = { id: given.id, name: given.name, confidence: musicBrainzNameConfidence(artistName, given.name) }
  return candidate.confidence >= SAME_NAME
    ? { status: 'AUTO_MATCHED', candidate, note: 'Same name as the MusicBrainz entry already set for this artist.' }
    : { status: 'NEEDS_REVIEW', candidate, note: `The MusicBrainz entry already set for this artist has a different name: ${given.name}.` }
}

/**
 * Look again at a match made before the current name rules: fetch the
 * matched entry, save its name, and score the name. A same-name automatic
 * match stands even where other MusicBrainz artists share the name, but then
 * its Spotify link is not saved, so the Spotify matcher does not lean on it.
 */
async function recheckSingleArtist(artist: MatchedArtist): Promise<MatchResult> {
  const { id: artistId, name: artistName, musicbrainzMatchStatus: status } = artist
  const mbid = artist.musicbrainzId!
  // Write only if the artist is still as this run read it: a person may have decided meanwhile
  const unchanged = { id: artistId, musicbrainzMatchStatus: status, musicbrainzId: mbid, musicbrainzMatchCheckedAt: null }
  const save = async (data: Prisma.ArtistUpdateManyMutationInput) =>
    (await prisma.artist.updateMany({ where: unchanged, data })).count > 0

  try {
    const data = await musicBrainzService.fetchArtistData(mbid)
    // The Spotify link is saved only for a match that counts: verified, or automatic and kept
    const looked = {
      musicbrainzName: data?.name ?? null,
      musicbrainzSpotifyId: null as string | null,
      musicbrainzMatchCheckedAt: new Date(),
    }

    if (status === 'VERIFIED') {
      // A person's decision is not judged again
      const link = data?.spotifyId ?? null
      const written = await save({ ...looked, musicbrainzSpotifyId: link })
      const spotifyQueued = written && await queueSpotifyRecheck(artistId, link, artist.musicbrainzSpotifyId)
      return { artistId, artistName, status, musicbrainzId: mbid, written, recheck: 'verified', spotifyQueued }
    }

    const confidence = data ? musicBrainzNameConfidence(artistName, data.name) : 0
    if (data && confidence >= SAME_NAME) {
      if (status !== 'AUTO_MATCHED') {
        const written = await save({ ...looked, musicbrainzMatchConfidence: confidence, musicbrainzMatchNote: 'Same name on MusicBrainz.' })
        return { artistId, artistName, status, musicbrainzId: mbid, confidence, written, recheck: 'inReview' }
      }
      const { link, sharing } = await linkIfNameUnshared(artistName, data)
      const written = await save({
        ...looked,
        musicbrainzSpotifyId: link,
        musicbrainzMatchConfidence: confidence,
        musicbrainzMatchNote: `Same name on MusicBrainz.${sharedNote(sharing)}`,
      })
      const spotifyQueued = written && await queueSpotifyRecheck(artistId, link, artist.musicbrainzSpotifyId)
      return { artistId, artistName, status, musicbrainzId: mbid, confidence, written, recheck: 'kept', spotifyQueued }
    }

    const written = await save({
      ...looked,
      ...NO_DETAILS(),
      musicbrainzMatchStatus: 'NEEDS_REVIEW',
      musicbrainzMatchConfidence: confidence,
      musicbrainzMatchNote: data
        ? `Name is close but not the same: ${data.name}.`
        : 'MusicBrainz no longer has the entry this was matched to.',
    })
    return {
      artistId,
      artistName,
      status: 'NEEDS_REVIEW',
      musicbrainzId: mbid,
      confidence,
      written,
      recheck: status === 'AUTO_MATCHED' ? 'toReview' : 'inReview',
    }
  } catch (err) {
    console.error(`Error re-checking artist ${artistName}:`, err)
    return failed(artistId, artistName, status, unchanged, err)
  }
}

/**
 * Manually set an artist's MusicBrainz match
 */
export async function manuallyMatchArtist(
  artistId: string,
  musicbrainzId: string
): Promise<MatchResult> {
  const artist = await prisma.artist.findUnique({
    where: { id: artistId },
  })

  if (!artist) {
    throw new Error('Artist not found')
  }

  try {
    const artistData = await musicBrainzService.fetchArtistData(musicbrainzId)

    if (!artistData) {
      throw new Error(`Invalid MusicBrainz artist ID: ${musicbrainzId}`)
    }

    await prisma.artist.update({
      where: { id: artistId },
      data: {
        musicbrainzId,
        musicbrainzMatchConfidence: 1.0, // Manual = 100% confidence
        musicbrainzMatchStatus: 'VERIFIED',
        musicbrainzName: artistData.name,
        musicbrainzSpotifyId: artistData.spotifyId,
        // A person's decision replaces any earlier reason, and is not re-checked
        musicbrainzMatchNote: null,
        musicbrainzMatchCheckedAt: new Date(),
        ...await copiedDetails(artistData),
      },
    })

    await queueSpotifyRecheck(artistId, artistData.spotifyId, artist.musicbrainzSpotifyId)

    return {
      artistId,
      artistName: artist.name,
      status: 'VERIFIED',
      musicbrainzId,
      confidence: 1.0,
      tagsCount: artistData.tags.length,
    }
  } catch (err) {
    throw new Error(
      `Failed to match artist: ${err instanceof Error ? err.message : 'Unknown error'}`
    )
  }
}

/**
 * Mark an artist as having no MusicBrainz presence
 */
export async function markArtistNoMatch(artistId: string): Promise<void> {
  await prisma.artist.update({
    where: { id: artistId },
    data: {
      musicbrainzId: null,
      musicbrainzMatchConfidence: null,
      musicbrainzMatchStatus: 'NO_MATCH',
      musicbrainzName: null,
      musicbrainzSpotifyId: null,
      // A person's decision replaces any earlier reason, and is not re-checked
      musicbrainzMatchNote: null,
      musicbrainzMatchCheckedAt: new Date(),
      ...NO_DETAILS(),
    },
  })
}

/**
 * Reset an artist to pending status (for re-matching)
 */
export async function resetArtistMatch(artistId: string): Promise<void> {
  await prisma.artist.update({
    where: { id: artistId },
    data: {
      musicbrainzMatchConfidence: null,
      musicbrainzMatchStatus: 'PENDING',
      // Nothing of the old decision is left, the candidate included, so the artist is searched
      // for afresh instead of the old candidate being taken on trust
      musicbrainzId: null,
      musicbrainzName: null,
      musicbrainzSpotifyId: null,
      musicbrainzMatchNote: null,
      musicbrainzMatchCheckedAt: null,
      ...NO_DETAILS(),
    },
  })
}

/**
 * Get statistics on artist matching status
 */
export async function getMatchingStats(): Promise<{
  pending: number
  autoMatched: number
  needsReview: number
  verified: number
  noMatch: number
  total: number
}> {
  const [pending, autoMatched, needsReview, verified, noMatch] = await Promise.all([
    prisma.artist.count({ where: { musicbrainzMatchStatus: 'PENDING' } }),
    prisma.artist.count({ where: { musicbrainzMatchStatus: 'AUTO_MATCHED' } }),
    prisma.artist.count({ where: { musicbrainzMatchStatus: 'NEEDS_REVIEW' } }),
    prisma.artist.count({ where: { musicbrainzMatchStatus: 'VERIFIED' } }),
    prisma.artist.count({ where: { musicbrainzMatchStatus: 'NO_MATCH' } }),
  ])

  return {
    pending,
    autoMatched,
    needsReview,
    verified,
    noMatch,
    total: pending + autoMatched + needsReview + verified + noMatch,
  }
}

