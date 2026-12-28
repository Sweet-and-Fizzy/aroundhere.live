/**
 * AI Curation Service
 *
 * Selects top picks from scored candidates. The line shown under a pick is the
 * event's own summary, so nothing new is written about a show here.
 * Quality over quantity - rejects weak matches.
 */

import { EVENT_TYPE_LABELS } from '../../../shared/utils/eventTypeLabels'
import { llmService } from '../llm'
import { MODELS } from '../llm/models'
import { placesForOtherKinds, withMusicShare } from './music-share'
import type { ScoredEvent, UserProfile } from './index'

type SectionType = 'weekend' | 'coming_up' | 'other_area'

export interface CuratedEvent {
  event: ScoredEvent['event']
  explanation: string
  score: number
}

// Scoring reasons that are about the reader ("a favorite venue", "an artist you
// follow") are kept out of the prompt; the score already counts them.
const ABOUT_THE_READER = /\b(you|your|favorite)\b/i

const LINE_MAX = 160

// The line under a pick: the event's summary, or its first sentence when the
// summary is long, or a cut at a word when that sentence is long too.
export function summaryLine(summary: string | null | undefined): string {
  const text = (summary ?? '').trim().replace(/\s+/g, ' ')
  if (text.length <= LINE_MAX) return text
  // A sentence ends at . ! or ? after a word of three or more letters, so "St." and "Dr." do not count
  const first = text.match(/^.*?[a-z]{3,}[.!?](?=\s)/)?.[0]
  if (first && first.length <= LINE_MAX) return first
  const cut = text.slice(0, LINE_MAX - 1)
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '')}…`
}

export interface CurationResult {
  picks: CuratedEvent[]
  tokensUsed: number
}

/**
 * Curate events using AI to select best matches and write explanations
 */
export async function curateEvents(
  candidates: ScoredEvent[],
  userProfile: UserProfile,
  options: {
    maxPicks?: number
    sectionType: SectionType
  }
): Promise<CurationResult> {
  const { maxPicks = 5, sectionType } = options

  if (candidates.length === 0) {
    return { picks: [], tokensUsed: 0 }
  }

  // Pre-filter to top candidates by score
  const topCandidates = candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(maxPicks * 2, 10)) // More to choose from; all ten ranked, or the kinds that score low are cut

  if (topCandidates.length === 0) {
    return { picks: [], tokensUsed: 0 }
  }

  const systemPrompt = buildSystemPrompt(userProfile, sectionType)
  const userPrompt = buildUserPrompt(topCandidates, maxPicks)

  try {
    const response = await llmService.complete({
      provider: 'anthropic',
      model: MODELS.curator,
      caller: 'recommendations curator',
      systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      temperature: 0.7,
      maxTokens: 2000,
    })

    const picks = parseAIResponse(response.content, topCandidates)

    return {
      picks: withMusicShare(picks, maxPicks, topCandidates),
      tokensUsed: response.usage?.totalTokens || 0,
    }
  } catch (error) {
    console.error('[AI Curator] Error calling LLM:', error)
    // Fallback: return top candidates without notes
    return {
      picks: withMusicShare(topCandidates, maxPicks).map((c) => ({
        event: c.event,
        explanation: summaryLine(c.event.summary),
        score: c.score,
      })),
      tokensUsed: 0,
    }
  }
}

function buildSystemPrompt(
  userProfile: UserProfile,
  sectionType: SectionType
): string {
  const favoriteGenres = userProfile.favoriteGenres
  const favoriteKinds = userProfile.favoriteEventTypes.map(kind => EVENT_TYPE_LABELS[kind] ?? kind)

  let sectionContext = ''
  if (sectionType === 'weekend') {
    sectionContext = `These are potential weekend picks (Friday through Sunday). Focus on events that would make for a great night out.`
  } else if (sectionType === 'other_area') {
    sectionContext = `These are events over the next few weeks in another area this person follows, not the one they live nearest. Choose only ones worth the trip.`
  } else {
    sectionContext = `These are upcoming events for the next couple weeks. Help the user plan ahead for shows they shouldn't miss.`
  }

  return `You are a local events curator helping personalize event recommendations for someone who goes out locally, mostly to live music unless their profile says otherwise.

${sectionContext}

USER PROFILE:
- Favorite genres: ${favoriteGenres.length > 0 ? favoriteGenres.join(', ') : 'not specified'}
${favoriteKinds.length > 0 ? `- Favorite kinds of event: ${favoriteKinds.join(', ')}` : ''}
${userProfile.interestDescription ? `- Interests: "${userProfile.interestDescription}"` : ''}

YOUR TASK:
1. Review the scored events and select the BEST matches for this user
2. Be selective - it's better to recommend 2-3 great matches than 5 mediocre ones
3. Skip events that don't seem like a good fit despite their score

OUTPUT FORMAT:
Respond with a JSON array of selected events:
[
  { "eventId": "..." },
  { "eventId": "..." }
]

Only include events you genuinely think the user would enjoy.`
}

function buildUserPrompt(candidates: ScoredEvent[], maxPicks: number): string {
  const eventsText = candidates
    .map((c, i) => {
      const artists = c.event.artists.map((a) => a.name).join(', ')
      const venue = c.event.venue?.name || 'Unknown venue'
      const genres = c.event.canonicalGenres.join(', ') || 'No genres listed'
      const kind = c.event.eventType ? EVENT_TYPE_LABELS[c.event.eventType] ?? c.event.eventType : 'Not given'
      const date = new Date(c.event.startsAt).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
      const reasons = c.reasons.filter((r) => !ABOUT_THE_READER.test(r)).join('; ')

      return `${i + 1}. [ID: ${c.event.id}] "${c.event.title}"
   Artists: ${artists || 'TBA'}
   Venue: ${venue}
   Date: ${date}
   Kind: ${kind}
   Genres: ${genres}
   Score: ${c.score.toFixed(2)}
   Why it might fit: ${reasons || 'none given'}
   ${c.event.summary ? `Summary: ${c.event.summary.slice(0, 200)}...` : ''}`
    })
    .join('\n\n')

  const { least, most } = placesForOtherKinds(candidates, maxPicks)
  const share = most > 0
    ? `\nSome of these are not music but are of a kind this person chose. Make ${least === most ? most : least > 0 ? `between ${least} and ${most}` : `up to ${most}`} of them part of your selection.`
    : ''

  return `Here are the top scored events to consider. Select up to ${maxPicks} that you think are the best fit:${share}

${eventsText}

Remember: Quality over quantity. If only 2 events are truly good matches, just recommend those 2.`
}

function parseAIResponse(
  content: string,
  candidates: ScoredEvent[]
): CuratedEvent[] {
  try {
    // Extract JSON from response (handle markdown code blocks)
    let jsonStr = content
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/)
    if (jsonMatch?.[1]) {
      jsonStr = jsonMatch[1].trim()
    } else {
      // Try to find raw JSON array
      const arrayMatch = content.match(/\[[\s\S]*\]/)
      if (arrayMatch) {
        jsonStr = arrayMatch[0]
      }
    }

    const parsed = JSON.parse(jsonStr) as Array<{ eventId: string }>

    if (!Array.isArray(parsed)) {
      throw new Error('Response is not an array')
    }

    // Map back to full event data
    const candidateMap = new Map(candidates.map((c) => [c.event.id, c]))

    return parsed
      .filter((item) => item.eventId && candidateMap.has(item.eventId))
      .map((item) => {
        const candidate = candidateMap.get(item.eventId)!
        return {
          event: candidate.event,
          explanation: summaryLine(candidate.event.summary),
          score: candidate.score,
        }
      })
  } catch (error) {
    console.error('[AI Curator] Failed to parse AI response:', error)
    console.error('[AI Curator] Raw content:', content.slice(0, 500))

    // Fallback: the candidates in order, for the caller to cut to length
    return candidates.map((c) => ({
      event: c.event,
      explanation: summaryLine(c.event.summary),
      score: c.score,
    }))
  }
}

/**
 * Batch curate for multiple sections (more efficient)
 */
export async function curateMultipleSections(
  weekendCandidates: ScoredEvent[],
  comingUpCandidates: ScoredEvent[],
  userProfile: UserProfile,
  maxPicksPerSection = 5
): Promise<{
  weekend: CuratedEvent[]
  comingUp: CuratedEvent[]
  tokensUsed: number
}> {
  // Run both curations in parallel
  const [weekendResult, comingUpResult] = await Promise.all([
    curateEvents(weekendCandidates, userProfile, {
      maxPicks: maxPicksPerSection,
      sectionType: 'weekend',
    }),
    curateEvents(comingUpCandidates, userProfile, {
      maxPicks: maxPicksPerSection,
      sectionType: 'coming_up',
    }),
  ])

  return {
    weekend: weekendResult.picks,
    comingUp: comingUpResult.picks,
    tokensUsed: weekendResult.tokensUsed + comingUpResult.tokensUsed,
  }
}
