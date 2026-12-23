/**
 * Decides the Spotify match for one of our artists: gathers what we know of
 * the act from its shows, and runs the name rules and the AI check against
 * Spotify. Writes nothing.
 */
import { prisma } from '../../utils/prisma'
import { spotifyService } from '../spotify/index'
import { looksLikeTribute } from '../spotify/tribute'
import { MODELS } from '../llm/models'
import { decideMatch, type Decision } from './decide'
import { judgeMatch, UnusableAnswerError, type EventEvidence } from './judge'

/** The AI check could not be reached. Nothing should be written for the artist. */
export class AiCheckError extends Error {
  /** The AI answered but not usably, as opposed to not being reachable */
  unusable = false
}

/** The first characters of a text, never cutting an emoji in half */
const start = (text: string | null, length: number) => (text ? Array.from(text).slice(0, length).join('') : null)

const SHOWS_SHOWN = 3
const ABOUT_LENGTH = 400
const OTHER_ACTS_SHOWN = 8

export async function decideSpotifyMatch(
  artist: { id: string; name: string },
  lookups: { remaining: number }
): Promise<Decision> {
  const [events, known] = await Promise.all([
    prisma.event.findMany({
      where: { isMusic: true, eventArtists: { some: { artistId: artist.id } } },
      select: {
        title: true,
        description: true,
        summary: true,
        startsAt: true,
        isCancelled: true,
        canonicalGenres: true,
        venue: { select: { name: true, city: true, state: true } },
        eventArtists: { select: { artist: { select: { id: true, name: true } } }, orderBy: { order: 'asc' } },
      },
    }),
    prisma.artist.findUnique({
      where: { id: artist.id },
      select: { musicbrainzMatchStatus: true, musicbrainzMatchCheckedAt: true, musicbrainzSpotifyId: true },
    }),
  ])

  const now = Date.now()
  const live = events.filter(e => !e.isCancelled)
  const upcoming = live.filter(e => e.startsAt.getTime() >= now).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  const past = live.filter(e => e.startsAt.getTime() < now).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())

  const evidence: EventEvidence[] = [...upcoming, ...past].slice(0, SHOWS_SHOWN).map(e => ({
    title: e.title,
    venue: e.venue?.name ?? null,
    town: [e.venue?.city, e.venue?.state].filter(Boolean).join(', ') || null,
    date: e.startsAt.toISOString().slice(0, 10),
    genres: e.canonicalGenres,
    about: start(e.summary || e.description, ABOUT_LENGTH),
    otherActs: e.eventArtists.map(ea => ea.artist).filter(a => a.id !== artist.id).map(a => a.name).slice(0, OTHER_ACTS_SHOWN),
  }))

  return decideMatch(
    {
      artistName: artist.name,
      isTribute: events.some(looksLikeTribute),
      hasUpcomingShow: upcoming.length > 0,
      events: evidence,
      musicbrainz: known && {
        status: known.musicbrainzMatchStatus,
        checkedAt: known.musicbrainzMatchCheckedAt,
        spotifyId: known.musicbrainzSpotifyId,
      },
    },
    {
      searchArtists: name => spotifyService.searchArtist(name, 10),
      searchCatalogue: (name, page) => spotifyService.searchCatalogue(name, page),
      lookup: { fetch: id => spotifyService.getArtistReleases(id), budget: lookups },
      judge: async (input) => {
        try {
          return await judgeMatch(input)
        } catch (err) {
          // Loaded here so that only a failure pulls in the alerting code
          const [{ reportModelFailure }, { reportProviderFailure }] = await Promise.all([import('../llm'), import('../alerting')])
          await reportModelFailure(err, MODELS.artistMatch, 'artist matching')
          await reportProviderFailure('anthropic', 'artist matching', err)
          const failure = new AiCheckError(err instanceof Error ? err.message : 'The AI check failed')
          failure.unusable = err instanceof UnusableAnswerError
          throw failure
        }
      },
    }
  )
}
