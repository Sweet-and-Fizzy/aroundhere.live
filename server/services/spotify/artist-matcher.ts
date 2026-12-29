/**
 * Artist Matcher Service
 *
 * The nightly job: decides a Spotify match for pending artists (name rules,
 * then the AI check for doubtful ones), chooses songs for accepted matches,
 * and looks again at matches made before the AI check.
 */

import { prisma } from '../../utils/prisma'
import { spotifyService } from './index'
import { decideSpotifyMatch, AiCheckError } from '../artist-match/spotify-decision'
import type { Decision } from '../artist-match/decide'
import { soonestShowFirst } from '../artist-match/soonest-show'
import { SpotifyRateLimitError, SpotifyReleasesUnavailableError, type PopularTrack } from './types'
import type { Prisma, SpotifyMatchStatus } from '@prisma/client'
import { PUBLIC_ONLY } from '../../utils/region-visibility'
import { pickArtistPhoto, PHOTO_FIELDS_CLEARED } from './artist-photo'

// Rate limiting
const DELAY_BETWEEN_ARTISTS_MS = 500  // Avoid hitting Spotify rate limits
const REPICK_BATCH = 200
const RECHECK_BATCH = 100
// The releases lookup allows about 100 requests a day and the song picker needs most of them
const RELEASE_LOOKUPS_PER_RUN = 20
// One bad answer is bad luck; three in a row is an outage, and every further artist would cost Spotify requests for nothing
const AI_FAILURES_BEFORE_STOPPING = 3

export interface MatchResult {
  artistId: string
  artistName: string
  status: SpotifyMatchStatus
  spotifyId?: string
  spotifyName?: string
  confidence?: number
  error?: string
  rateLimited?: boolean
  songsWaiting?: boolean // Matched, but the songs need the releases lookup Spotify is refusing
  written?: boolean      // False when the artist had changed since the run read it, so nothing was saved
  aiFailed?: boolean     // The AI check failed; the match was not settled
  aiUnusable?: boolean   // It failed by answering unusably, not by being out of reach
  decidedBy?: 'name' | 'ai' | 'musicbrainz'
}

export interface MatchJobResult {
  processed: number
  autoMatched: number
  needsReview: number
  noMatch: number
  errors: number
  rateLimited: boolean  // Stopped early; the remaining artists stay pending for the next run
  songsRepicked: number // Approved artists whose songs were chosen again, by artist ID
  repickedEmpty: number // Of those, how many have no songs of their own, so drop out of the playlists
  songsWaiting: number  // Artists whose songs need the releases lookup, which Spotify is refusing for now
  calls: number         // Spotify requests this run made
  budgetReached: boolean
  acceptedByAi: number  // New artists the AI check matched
  rejectedByAi: number  // New artists the AI check found nobody for
  unsureByAi: number    // New artists the AI check could not settle, now in review
  confirmedByMusicbrainz: number
  aiFailures: number    // Artists left as they were because the AI check could not be reached
  aiStopped: boolean    // The run stopped early after repeated AI failures
  rechecked: number     // Existing matches looked at again
  recheckKept: number
  recheckFlagged: number     // Unsure: still in playlists, flagged for a look
  recheckToReview: number    // Automatic matches moved to review
  recheckAccepted: number    // Artists in review the re-check matched
  recheckRejected: number    // Artists in review the re-check found nobody for
  recheckStillInReview: number
  results: MatchResult[]
}

// Spotify does not publish our daily quota. About 850 requests in a day used it up on 2026-12-15.
export const NIGHTLY_CALL_BUDGET = 200
const REFRESH_CALL_BUDGET = 300
const APPROVED: SpotifyMatchStatus[] = ['AUTO_MATCHED', 'VERIFIED']

const THIN_EVIDENCE = 'Judged without the full list of releases for'
/**
 * An attempt that settles nothing for a reason that may be the artist's own
 * (an unusable AI answer, or too little evidence) only dates itself. Both
 * queues take artists never tried first, then the longest since tried, and
 * leave one tried lately alone, or the same ones would fill every night.
 * An AI that cannot be reached is the night's fault: nothing is dated, and
 * the artist is first in line the next night.
 */
const NEVER_TRIED_FIRST = { spotifyMatchTriedAt: { sort: 'asc', nulls: 'first' } } as const
const TRY_AGAIN_AFTER_DAYS = 7
const notTriedLately = (): Prisma.ArtistWhereInput => ({
  OR: [{ spotifyMatchTriedAt: null }, { spotifyMatchTriedAt: { lt: new Date(Date.now() - TRY_AGAIN_AFTER_DAYS * 86_400_000) } }],
})
// Five unusable answers with no usable one between them is the night, not the artists
const UNUSABLE_ANSWERS_BEFORE_STOPPING = 5

/**
 * Pending artists with a music event. Comedians, authors and others who only
 * appear at non-music events are never looked up.
 */
function findPendingMusicians(take: number, event: Prisma.EventWhereInput, excludeIds: string[] = []) {
  return prisma.artist.findMany({
    where: {
      spotifyMatchStatus: 'PENDING',
      id: { notIn: excludeIds },
      AND: [notTriedLately()],
      eventArtists: { some: { event: { ...event, isMusic: true } } },
    },
    take,
    orderBy: [NEVER_TRIED_FIRST, { createdAt: 'asc' }],
  })
}

/** Of those with a show coming up, the ones playing soonest. */
async function findPendingPlayingSoonest(take: number, where: Prisma.EventWhereInput, excludeIds: string[] = []) {
  const event = { ...where, ...UPCOMING_MUSIC() }
  const artists = await prisma.artist.findMany({
    where: {
      spotifyMatchStatus: 'PENDING',
      id: { notIn: excludeIds },
      AND: [notTriedLately()],
      eventArtists: { some: { event } },
    },
    orderBy: [NEVER_TRIED_FIRST, { createdAt: 'asc' }],
    select: { id: true, name: true, spotifyMatchTriedAt: true, eventArtists: { where: { event }, select: { event: { select: { startsAt: true } } } } },
  })
  return soonestShowFirst(artists, artist => artist.spotifyMatchTriedAt !== null).slice(0, take)
}

/**
 * Approved artists whose stored songs were chosen by name, so may belong to
 * someone else with that name.
 */
function findSongsPickedByName(take: number, where: Prisma.ArtistWhereInput, excludeIds: string[] = []) {
  return prisma.artist.findMany({
    where: {
      spotifyTracksById: false,
      spotifyId: { not: null },
      spotifyMatchStatus: { in: APPROVED },
      id: { notIn: excludeIds },
      ...where,
    },
    take,
    // Longest since the last attempt first, so one that keeps failing does not hold up the rest
    orderBy: { spotifyTracksUpdatedAt: { sort: 'asc', nulls: 'first' } },
  })
}

/** Note a failed attempt at an artist's songs. The songs themselves are left as they were. */
function noteFailedSongAttempt(artistId: string) {
  return prisma.artist.update({ where: { id: artistId }, data: { spotifyTracksUpdatedAt: new Date() } })
}

/**
 * The nightly job: match new artists playing soon, choose songs again for
 * approved artists whose songs were picked by name, then work through the
 * backlog of pending artists. Stops starting artists once `maxCalls` Spotify
 * requests have been made.
 */
export async function matchPendingArtists(
  limit = 50,
  maxCalls = NIGHTLY_CALL_BUDGET
): Promise<MatchJobResult> {
  if (!spotifyService.isConfigured()) {
    throw new Error('Spotify API not configured')
  }

  const result: MatchJobResult = {
    processed: 0,
    autoMatched: 0,
    needsReview: 0,
    noMatch: 0,
    errors: 0,
    rateLimited: false,
    songsRepicked: 0,
    repickedEmpty: 0,
    songsWaiting: 0,
    calls: 0,
    budgetReached: false,
    acceptedByAi: 0,
    rejectedByAi: 0,
    unsureByAi: 0,
    confirmedByMusicbrainz: 0,
    aiFailures: 0,
    aiStopped: false,
    rechecked: 0,
    recheckKept: 0,
    recheckFlagged: 0,
    recheckToReview: 0,
    recheckAccepted: 0,
    recheckRejected: 0,
    recheckStillInReview: 0,
    results: [],
  }
  const lookups = { remaining: RELEASE_LOOKUPS_PER_RUN }

  const callsAtStart = spotifyService.callCount
  /** Whether another artist may be started. Call it only with an artist waiting, since it records a stop. */
  const mayContinue = () => {
    result.calls = spotifyService.callCount - callsAtStart
    if (result.calls >= maxCalls) result.budgetReached = true
    return !result.rateLimited && !result.budgetReached && !result.aiStopped
  }
  /** The same, for work that needs no AI and so carries on through an AI outage */
  const mayContinueWithoutAi = () => {
    result.calls = spotifyService.callCount - callsAtStart
    if (result.calls >= maxCalls) result.budgetReached = true
    return !result.rateLimited && !result.budgetReached
  }
  const stopped = () => result.rateLimited || result.budgetReached || result.aiStopped
  // An unusable answer is as likely the artist as the night, so it takes more of them in a
  // row to stop the run than failures to reach the AI. Any answer shows the AI is reachable.
  let unreachableInARow = 0
  let unusableInARow = 0
  const noteAi = (failed: boolean, unusable = false) => {
    if (failed) result.aiFailures++
    unreachableInARow = failed && !unusable ? unreachableInARow + 1 : 0
    if (!failed) unusableInARow = 0
    else if (unusable) unusableInARow++
    if (unreachableInARow >= AI_FAILURES_BEFORE_STOPPING || unusableInARow >= UNUSABLE_ANSWERS_BEFORE_STOPPING) result.aiStopped = true
  }

  const match = async (pendingArtists: { id: string; name: string }[]) => {
    for (const artist of pendingArtists) {
      if (!mayContinue()) return
      const matchResult = await matchSingleArtist(artist.id, artist.name, lookups)
      // A person settled this artist while the run was working: their decision stands
      if (matchResult.written === false) continue
      result.results.push(matchResult)
      result.processed++

      switch (matchResult.status) {
        case 'AUTO_MATCHED':
          result.autoMatched++
          break
        case 'NEEDS_REVIEW':
          result.needsReview++
          break
        case 'NO_MATCH':
          result.noMatch++
          break
      }

      if (matchResult.error) {
        result.errors++
      }
      if (matchResult.aiFailed) noteAi(true, matchResult.aiUnusable)
      else if (matchResult.decidedBy === 'ai') noteAi(false)
      if (matchResult.songsWaiting) result.songsWaiting++
      if (matchResult.decidedBy === 'musicbrainz') result.confirmedByMusicbrainz++
      if (matchResult.decidedBy === 'ai') {
        if (matchResult.status === 'AUTO_MATCHED') result.acceptedByAi++
        if (matchResult.status === 'NO_MATCH') result.rejectedByAi++
        if (matchResult.status === 'NEEDS_REVIEW') result.unsureByAi++
      }

      // Every further request would be refused too
      if (matchResult.rateLimited) {
        result.rateLimited = true
      }

      await sleep(DELAY_BETWEEN_ARTISTS_MS)
    }
  }

  // Artists with upcoming shows in regions people can see first, since they feed the playlists.
  // Those of a city still being built wait until the public work below is done.
  const upcoming = await findPendingPlayingSoonest(limit, { ...PUBLIC_ONLY.event })
  await match(upcoming)

  if (!result.rateLimited && !result.budgetReached) await repickSongs(result, mayContinueWithoutAi)

  // Matches made before the AI check: those feeding the playlists first
  const playingSoon = stopped() ? [] : await findUnchecked({ eventArtists: { some: { event: UPCOMING_MUSIC() } } })
  await recheck(playingSoon, result, lookups, mayContinue, noteAi)

  if (!stopped() && upcoming.length < limit) {
    // Upcoming shows in hidden regions, then the backlog
    const elsewhere = await findPendingPlayingSoonest(limit - upcoming.length, {}, upcoming.map(a => a.id))
    await match(elsewhere)
    const started = [...upcoming, ...elsewhere]
    if (!stopped() && started.length < limit) {
      await match(await findPendingMusicians(limit - started.length, {}, started.map(a => a.id)))
    }
  }

  if (!stopped()) {
    await recheck(await findUnchecked({}, playingSoon.map(a => a.id)), result, lookups, mayContinue, noteAi)
  }

  result.calls = spotifyService.callCount - callsAtStart
  return result
}

const UPCOMING_MUSIC = (): Prisma.EventWhereInput => ({ isMusic: true, isCancelled: false, startsAt: { gte: new Date() } })

/** Matches not yet looked at under the current rules. Automatic ones first, then those in review. */
function findUnchecked(where: Prisma.ArtistWhereInput, excludeIds: string[] = []) {
  return prisma.artist.findMany({
    where: {
      ...where,
      spotifyMatchCheckedAt: null,
      spotifyMatchStatus: { in: ['AUTO_MATCHED', 'NEEDS_REVIEW'] },
      id: { notIn: excludeIds },
      AND: [notTriedLately()],
    },
    take: RECHECK_BATCH,
    // The status enum lists AUTO_MATCHED before NEEDS_REVIEW
    orderBy: [NEVER_TRIED_FIRST, { spotifyMatchStatus: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, name: true, spotifyId: true, spotifyName: true, spotifyMatchStatus: true },
  })
}

/**
 * Look again at existing matches. An automatic match that is confirmed, or
 * that the AI is only unsure about, keeps its place in the playlists; one the
 * decision does not support goes to a person. A failure writes nothing.
 */
async function recheck(
  artists: { id: string; name: string; spotifyId: string | null; spotifyName: string | null; spotifyMatchStatus: SpotifyMatchStatus }[],
  result: MatchJobResult,
  lookups: { remaining: number },
  mayContinue: () => boolean,
  noteAi: (failed: boolean, unusable?: boolean) => void
): Promise<void> {
  for (const artist of artists) {
    if (!mayContinue()) return
    // Write only if the artist is still as this run read it: a person may have decided meanwhile
    const unchanged = { id: artist.id, spotifyMatchStatus: artist.spotifyMatchStatus, spotifyMatchCheckedAt: null }
    const write = async (data: Prisma.ArtistUpdateManyMutationInput) =>
      (await prisma.artist.updateMany({ where: unchanged, data })).count > 0

    try {
      const decision = await decideSpotifyMatch(artist, lookups)
      const byAi = decision.outcome === 'accept' ? decision.source === 'ai' : decision.byAi
      if (byAi) noteAi(false)
      const looked = {
        spotifyMatchSource: decision.outcome === 'accept' ? decision.source : byAi ? 'ai' : 'name',
        spotifyMatchNote: decision.note,
        spotifyMatchCheckedAt: new Date(),
      }
      let written: boolean
      let count: 'recheckKept' | 'recheckFlagged' | 'recheckToReview' | 'recheckAccepted' | 'recheckRejected' | 'recheckStillInReview'

      if (artist.spotifyMatchStatus === 'NEEDS_REVIEW') {
        if (decision.outcome === 'unsure') {
          // Stays in review with the candidate already there, now with a reason
          written = await write(looked)
          count = 'recheckStillInReview'
        } else if (decision.outcome === 'none' && decision.incomplete.length > 0) {
          // Not enough to drop the candidate: it stays, unchecked, for a night with lookups to spare
          written = await write({ spotifyMatchNote: `${decision.note} ${THIN_EVIDENCE} every Spotify artist weighed, so it stays in review.`, spotifyMatchTriedAt: new Date() })
          count = 'recheckStillInReview'
        } else {
          // The candidate that was in review is about to be replaced or removed, so the note keeps it
          const was = decision.outcome === 'none' && artist.spotifyId
            ? ` Was in review against ${artist.spotifyName ?? 'Spotify artist'} (${artist.spotifyId}).`
            : ''
          written = (await saveDecision(artist.id, artist.name, { ...decision, note: decision.note + was }, unchanged)).written
          count = decision.outcome === 'accept' ? 'recheckAccepted' : 'recheckRejected'
        }
      } else if (decision.outcome === 'accept' && decision.candidate.id === artist.spotifyId) {
        written = await write({ ...looked, spotifyMatchFlagged: false })
        count = 'recheckKept'
      } else if (decision.outcome === 'unsure' && decision.byAi && artist.spotifyId && decision.considered.includes(artist.spotifyId)) {
        // The matched artist is one of those the AI could not choose between
        written = await write({ ...looked, spotifyMatchFlagged: true })
        count = 'recheckFlagged'
      } else if (decision.outcome === 'none' && artist.spotifyId && decision.incomplete.includes(artist.spotifyId)) {
        // "Nobody fits" was reached without the matched artist's full releases, which is how a
        // correct match gets rejected. Not enough to take the songs out of the playlists.
        // Left unchecked, so it is judged again on a night with lookups to spare.
        written = await write({
          spotifyMatchNote: `${decision.note} ${THIN_EVIDENCE} the matched Spotify artist, so the match stays for now.`,
          spotifyMatchFlagged: true,
          spotifyMatchTriedAt: new Date(),
        })
        count = 'recheckFlagged'
      } else {
        // Nothing supports the match as it stands: the decision picked a different artist or
        // nobody, or never weighed the matched one. It overturns an earlier decision, so a
        // person sees it. The stored Spotify artist is left for them to compare.
        const note = decision.outcome === 'accept'
          ? `Re-check picked a different Spotify artist: ${decision.candidate.name} (${decision.candidate.id}). ${decision.note}`
          : decision.outcome === 'unsure' && decision.byAi
            ? `The matched Spotify artist was not among those weighed on re-check. ${decision.note}`
            : decision.note
        written = await write({ ...looked, spotifyMatchNote: note, spotifyMatchStatus: 'NEEDS_REVIEW', spotifyMatchFlagged: false })
        count = 'recheckToReview'
      }
      if (written) {
        result.rechecked++
        result[count]++
      }
    } catch (err) {
      console.error(`Failed to re-check ${artist.name}:`, err)
      result.errors++
      if (err instanceof SpotifyRateLimitError) result.rateLimited = true
      if (err instanceof AiCheckError) {
        noteAi(true, err.unusable)
        // Nothing is settled; the date only keeps the artist from being first again tomorrow
        if (err.unusable) await write({ spotifyMatchTriedAt: new Date() }).catch(e => console.error(`Failed to date the attempt for ${artist.name}:`, e))
      }
    }
    await sleep(DELAY_BETWEEN_ARTISTS_MS)
  }
}

/**
 * Choose songs again, by artist ID, for approved artists: those in a playlist
 * now, then the others playing soon. The match itself is not judged.
 */
async function repickSongs(result: MatchJobResult, mayContinue: () => boolean): Promise<void> {
  const inPlaylists = await findSongsPickedByName(REPICK_BATCH, { spotifyPlaylistTracks: { some: {} } })
  const playingSoon = await findSongsPickedByName(
    REPICK_BATCH,
    { eventArtists: { some: { event: { isMusic: true, isCancelled: false, startsAt: { gte: new Date() } } } } },
    inPlaylists.map(a => a.id)
  )

  for (const artist of [...inPlaylists, ...playingSoon]) {
    if (!mayContinue()) return
    try {
      const tracks = await spotifyService.getPopularTracks(artist.spotifyId!, 4, artist.spotifyName || artist.name)
      await prisma.artist.update({
        where: { id: artist.id },
        data: {
          spotifyPopularTracks: JSON.parse(JSON.stringify(tracks)),
          spotifyTracksUpdatedAt: new Date(),
          spotifyTracksById: true,
        },
      })
      result.songsRepicked++
      if (tracks.length === 0) result.repickedEmpty++
    } catch (err) {
      if (err instanceof SpotifyReleasesUnavailableError) {
        // Keep the songs found so far. The artist stays queued for the rest, and the attempt is
        // dated so it goes to the back and the artists behind it get their turn.
        result.songsWaiting++
        await prisma.artist.update({
          where: { id: artist.id },
          data: {
            spotifyTracksUpdatedAt: new Date(),
            ...(err.partial.length > 0
              ? { spotifyPopularTracks: JSON.parse(JSON.stringify(err.partial)), spotifyTracksById: false }
              : {}),
          },
        })
        await sleep(DELAY_BETWEEN_ARTISTS_MS)
        continue
      }
      // The stored songs stay until a later run succeeds
      console.error(`Failed to re-pick songs for ${artist.name}:`, err)
      result.errors++
      if (err instanceof SpotifyRateLimitError) result.rateLimited = true
      else await noteFailedSongAttempt(artist.id)
    }
    await sleep(DELAY_BETWEEN_ARTISTS_MS)
  }
}

/**
 * Decide and save the Spotify match for one artist. `lookups` is the run's
 * shared allowance of release lookups.
 */
export async function matchSingleArtist(
  artistId: string,
  artistName: string,
  lookups: { remaining: number } = { remaining: RELEASE_LOOKUPS_PER_RUN }
): Promise<MatchResult> {
  // Only while still pending: a person may have settled the artist since the run read its list
  const stillPending = { id: artistId, spotifyMatchStatus: 'PENDING' } as const
  try {
    const decision = await decideSpotifyMatch({ id: artistId, name: artistName }, lookups)
    if (decision.outcome === 'none' && decision.candidate && decision.incomplete.length > 0) {
      // "Nobody fits" without a candidate's full releases is how a correct match gets rejected.
      // It goes to review unchecked, so it is judged again on a night with lookups to spare.
      const thin: Decision = {
        outcome: 'unsure',
        candidate: decision.candidate,
        note: `${decision.note} ${THIN_EVIDENCE} every Spotify artist weighed, so a person should look.`,
        byAi: true,
        considered: decision.considered,
      }
      return await saveDecision(artistId, artistName, thin, stillPending, false)
    }
    return await saveDecision(artistId, artistName, decision, stillPending)
  } catch (err) {
    console.error(`Error matching artist ${artistName}:`, err)
    if (err instanceof AiCheckError && err.unusable) {
      // Nothing is settled; the date only keeps the artist from being first again tomorrow
      await prisma.artist.updateMany({ where: stillPending, data: { spotifyMatchTriedAt: new Date() } })
        .catch(e => console.error(`Failed to date the attempt for ${artistName}:`, e))
    }

    return {
      artistId,
      artistName,
      status: 'PENDING',  // Nothing was written, so the artist is tried again later
      error: err instanceof Error ? err.message : 'Unknown error',
      rateLimited: err instanceof SpotifyRateLimitError,
      aiFailed: err instanceof AiCheckError,
      aiUnusable: err instanceof AiCheckError && err.unusable,
    }
  }
}

/**
 * Save a decision as the artist's match: accepted, in review, or not on
 * Spotify. Writes only to the artist matching `only`, and says whether it did.
 */
async function saveDecision(
  artistId: string,
  artistName: string,
  decision: Decision,
  only: Prisma.ArtistWhereInput,
  settled = true
): Promise<MatchResult & { written: boolean }> {
  const decidedBy = decision.outcome === 'accept' ? decision.source : decision.byAi ? 'ai' : 'name'
  const looked = {
    spotifyMatchSource: decidedBy,
    spotifyMatchNote: decision.note,
    // Unsettled: left unchecked and dated, so the re-check comes back to it
    ...(settled ? { spotifyMatchCheckedAt: new Date() } : { spotifyMatchCheckedAt: null, spotifyMatchTriedAt: new Date() }),
    spotifyMatchFlagged: false,
  }

  if (decision.outcome === 'none') {
    const { count } = await prisma.artist.updateMany({
      where: only,
      data: {
        ...looked,
        spotifyId: null,
        spotifyName: null,
        ...PHOTO_FIELDS_CLEARED,
        spotifyMatchStatus: 'NO_MATCH',
        spotifyMatchConfidence: decision.candidate?.confidence ?? 0,
        spotifyPopularTracks: [],
        spotifyTracksUpdatedAt: null,
        spotifyTracksById: false,
      },
    })
    return { artistId, artistName, status: 'NO_MATCH', decidedBy, written: count > 0 }
  }

  const { candidate } = decision
  const status: SpotifyMatchStatus = decision.outcome === 'accept' ? 'AUTO_MATCHED' : 'NEEDS_REVIEW'

  // Songs only for an accepted match. One in review is not public, and the
  // playlist sync fetches songs for a match a person later approves.
  let popularTracks = null
  let partialTracks: PopularTrack[] = []
  let songsWaiting = false
  if (status === 'AUTO_MATCHED') {
    try {
      popularTracks = await spotifyService.getPopularTracks(candidate.id, 4, candidate.name)
    } catch (err) {
      if (err instanceof SpotifyRateLimitError) throw err
      if (err instanceof SpotifyReleasesUnavailableError) {
        partialTracks = err.partial
        songsWaiting = true
      } else console.warn(`Failed to get tracks for ${artistName}:`, err)
    }
  }

  const { count } = await prisma.artist.updateMany({
    where: only,
    data: {
      ...looked,
      spotifyId: candidate.id,
      spotifyName: candidate.name,
      // The candidates carry no images: the nightly photo step, run after matching, fetches it
      ...PHOTO_FIELDS_CLEARED,
      spotifyMatchConfidence: candidate.confidence,
      spotifyMatchStatus: status,
      // Without the full set of songs for this match, clear any left from an earlier one and
      // keep what was found. Not marked complete, so the sync or the nightly re-pick finishes it.
      spotifyPopularTracks: JSON.parse(JSON.stringify(popularTracks ?? partialTracks)),
      spotifyTracksUpdatedAt: popularTracks ? new Date() : null,
      spotifyTracksById: !!popularTracks,
    },
  })

  return {
    artistId,
    artistName,
    status,
    spotifyId: candidate.id,
    spotifyName: candidate.name,
    confidence: candidate.confidence,
    songsWaiting,
    decidedBy,
    written: count > 0,
  }
}

/** A person's decision replaces any earlier reason or flag, and is not re-checked. */
const DECIDED_BY_A_PERSON = () => ({
  spotifyMatchSource: 'manual',
  spotifyMatchNote: null,
  spotifyMatchCheckedAt: new Date(),
  spotifyMatchFlagged: false,
})

/**
 * Manually set an artist's Spotify match
 */
export async function manuallyMatchArtist(
  artistId: string,
  spotifyId: string
): Promise<MatchResult> {
  const artist = await prisma.artist.findUnique({
    where: { id: artistId },
  })

  if (!artist) {
    throw new Error('Artist not found')
  }

  try {
    // Fetch artist info from Spotify using the artist ID
    const spotifyArtist = await spotifyService.getArtistById(spotifyId)

    if (!spotifyArtist) {
      throw new Error(`Invalid Spotify artist ID: ${spotifyId}`)
    }

    // Fetch popular tracks
    let popularTracks = null
    try {
      popularTracks = await spotifyService.getPopularTracks(spotifyId, 4, spotifyArtist.name)
    } catch (err) {
      console.warn(`Failed to get tracks for artist ${spotifyId}:`, err)
    }

    await prisma.artist.update({
      where: { id: artistId },
      data: {
        spotifyId,
        spotifyName: spotifyArtist.name,
        spotifyPhotoUrl: pickArtistPhoto(spotifyArtist.images),
        spotifyPhotoFor: spotifyId,
        spotifyPhotoFetchedAt: new Date(),
        spotifyMatchConfidence: 1.0,  // Manual = 100% confidence
        spotifyMatchStatus: 'VERIFIED',
        ...DECIDED_BY_A_PERSON(),
        // Without songs for this match, clear any left from an earlier one; the playlist sync fetches them
        spotifyPopularTracks: popularTracks ? JSON.parse(JSON.stringify(popularTracks)) : [],
        spotifyTracksUpdatedAt: popularTracks ? new Date() : null,
        spotifyTracksById: !!popularTracks,
      },
    })

    return {
      artistId,
      artistName: artist.name,
      status: 'VERIFIED',
      spotifyId,
      spotifyName: spotifyArtist.name,
      confidence: 1.0,
    }
  } catch (err) {
    throw new Error(
      `Failed to match artist: ${err instanceof Error ? err.message : 'Unknown error'}`
    )
  }
}

/**
 * Mark an artist as having no Spotify presence
 */
export async function markArtistNoMatch(artistId: string): Promise<void> {
  await prisma.artist.update({
    where: { id: artistId },
    data: {
      spotifyId: null,
      spotifyName: null,
      spotifyMatchConfidence: null,
      spotifyMatchStatus: 'NO_MATCH',
      spotifyPopularTracks: undefined,
      spotifyTracksUpdatedAt: null,
      ...PHOTO_FIELDS_CLEARED,
      ...DECIDED_BY_A_PERSON(),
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
      spotifyId: null,
      spotifyName: null,
      spotifyMatchConfidence: null,
      spotifyMatchStatus: 'PENDING',
      spotifyPopularTracks: undefined,
      spotifyTracksUpdatedAt: null,
      ...PHOTO_FIELDS_CLEARED,
      // Nothing of the old decision is left, so the artist is matched afresh
      spotifyMatchSource: null,
      spotifyMatchNote: null,
      spotifyMatchCheckedAt: null,
      spotifyMatchTriedAt: null,
      spotifyMatchFlagged: false,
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
  flagged: number
  total: number
}> {
  const [pending, autoMatched, needsReview, verified, noMatch, flagged] =
    await Promise.all([
      prisma.artist.count({
        where: { spotifyMatchStatus: 'PENDING', eventArtists: { some: { event: { isMusic: true } } } },
      }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'AUTO_MATCHED' } }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'NEEDS_REVIEW' } }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'VERIFIED' } }),
      prisma.artist.count({ where: { spotifyMatchStatus: 'NO_MATCH' } }),
      // Automatic matches a re-check was unsure about: still in playlists, shown in the review list
      prisma.artist.count({ where: { spotifyMatchStatus: 'AUTO_MATCHED', spotifyMatchFlagged: true } }),
    ])

  return {
    pending,
    autoMatched,
    needsReview,
    verified,
    noMatch,
    flagged,
    total: pending + autoMatched + needsReview + verified + noMatch,
  }
}

/**
 * Refresh songs for approved artists whose songs are old, missing, or were
 * chosen by name (run weekly)
 */
export async function refreshPopularTracks(
  olderThanDays = 30,
  limit = 100,
  maxCalls = REFRESH_CALL_BUDGET
): Promise<{ updated: number; waiting: number; errors: number; rateLimited: boolean }> {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - olderThanDays)

  const artists = await prisma.artist.findMany({
    where: {
      spotifyId: { not: null },
      spotifyMatchStatus: { in: APPROVED },
      OR: [
        { spotifyTracksById: false },
        { spotifyTracksUpdatedAt: null },
        { spotifyTracksUpdatedAt: { lt: cutoff } },
      ],
    },
    take: limit,
    orderBy: [{ spotifyTracksById: 'asc' }, { spotifyTracksUpdatedAt: { sort: 'asc', nulls: 'first' } }],
  })

  let updated = 0
  let waiting = 0
  let errors = 0
  const callsAtStart = spotifyService.callCount

  for (const artist of artists) {
    if (spotifyService.callCount - callsAtStart >= maxCalls) break
    try {
      const tracks = await spotifyService.getPopularTracks(artist.spotifyId!, 4, artist.spotifyName || artist.name)

      await prisma.artist.update({
        where: { id: artist.id },
        data: {
          spotifyPopularTracks: JSON.parse(JSON.stringify(tracks)),
          spotifyTracksUpdatedAt: new Date(),
          spotifyTracksById: true,
        },
      })

      updated++
    } catch (err) {
      if (err instanceof SpotifyReleasesUnavailableError) {
        // Only the releases lookup is refused. Keep this artist's songs as they are, and date the
        // attempt so the same artists are not first in line every week.
        waiting++
        await noteFailedSongAttempt(artist.id)
        await sleep(DELAY_BETWEEN_ARTISTS_MS)
        continue
      }
      console.error(`Failed to refresh tracks for ${artist.name}:`, err)
      errors++
      // Every further request would be refused too
      if (err instanceof SpotifyRateLimitError) return { updated, waiting, errors, rateLimited: true }
      await noteFailedSongAttempt(artist.id)
    }

    await sleep(DELAY_BETWEEN_ARTISTS_MS)
  }

  return { updated, waiting, errors, rateLimited: false }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
