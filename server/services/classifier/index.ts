import anthropic from '../../utils/anthropic'
import { MODELS } from '../llm/models'
import { reportModelFailure } from '../llm'
import { reportProviderFailure } from '../alerting'
import type {
  ClassificationInput,
  ClassificationResult,
  CanonicalGenre,
  EventType,
} from './types'
import { CANONICAL_GENRES, EVENT_TYPES } from './types'
import { artistsInListing, canHaveArtists } from './artists'
import {
  CLASSIFICATION_SYSTEM_PROMPT,
  NOTICE_CONFIRM_SYSTEM_PROMPT,
  buildClassificationPrompt,
  buildNoticeConfirmPrompt,
} from './prompts'

const MODEL = process.env.CLASSIFIER_MODEL || MODELS.classifier
// A second check that is slow or fails counts as "event", so it gets a short
// limit and no retry
const NOTICE_CONFIRM_TIMEOUT_MS = 10_000

/** Take a model's JSON answer out of the markdown code block it sometimes adds. */
function withoutCodeFence(text: string): string {
  const trimmed = text.trim()
  return trimmed.startsWith('```') ? trimmed.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '') : trimmed
}

/**
 * How sure an answer is that a listing is a venue notice. Anything short of an
 * explicit "notice" with a number from 0 to 1 counts as an event: 0. A number
 * outside that range is on some other scale, so it is not read as certainty.
 */
function noticeConfidenceOf(raw: { isVenueNotice?: unknown; noticeConfidence?: unknown }): number {
  const value = raw.noticeConfidence
  return raw.isVenueNotice === true && typeof value === 'number' && value >= 0 && value <= 1 ? value : 0
}

export class EventClassifier {
  /**
   * Classify a batch of events using Claude
   */
  async classifyBatch(events: ClassificationInput[]): Promise<ClassificationResult[]> {
    if (events.length === 0) return []

    try {
      const response = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 8192,
        system: CLASSIFICATION_SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: buildClassificationPrompt(events),
          },
        ],
      })

      // Extract text content from response
      const textContent = response.content.find((c) => c.type === 'text')
      if (!textContent || textContent.type !== 'text') {
        throw new Error('No text content in response')
      }

      // Parse JSON response (handle potential markdown code blocks)
      const results = JSON.parse(withoutCodeFence(textContent.text)) as ClassificationResult[]
      return results.map((r) => this.validateResult(r, events.find((e) => e.id === r.eventId)))
    } catch (error) {
      console.error('[Classifier] Error calling Claude API:', error)
      await reportModelFailure(error, MODEL, 'event classifier')
      await reportProviderFailure('anthropic', 'event classifier', error)
      throw error
    }
  }

  /**
   * Validate and sanitize a classification result
   */
  private validateResult(
    raw: Partial<ClassificationResult> & { isVenueNotice?: unknown },
    event?: ClassificationInput
  ): ClassificationResult {
    const isMusic = typeof raw.isMusic === 'boolean' ? raw.isMusic : true

    const eventType = EVENT_TYPES.includes(raw.eventType as EventType)
      ? (raw.eventType as EventType)
      : 'MUSIC'

    const canonicalGenres = (raw.canonicalGenres || [])
      .filter((g): g is CanonicalGenre => CANONICAL_GENRES.includes(g as CanonicalGenre))
      .slice(0, 5)

    const confidence =
      typeof raw.confidence === 'number' ? Math.max(0, Math.min(1, raw.confidence)) : 0.5

    // Validate summary - should be a non-empty string or null
    const summary = typeof raw.summary === 'string' && raw.summary.trim().length > 0
      ? raw.summary.trim().slice(0, 500) // Cap at 500 chars just in case
      : undefined

    return {
      eventId: raw.eventId || '',
      isMusic,
      eventType,
      canonicalGenres,
      artists: event && canHaveArtists(isMusic, eventType) ? artistsInListing(raw.artists, event) : [],
      confidence,
      reasoning: raw.reasoning,
      summary,
      noticeConfidence: noticeConfidenceOf(raw),
    }
  }

  /**
   * Judge one listing on its own: how sure is the model that it is a venue
   * notice? The request holds that listing and nothing else, so no other
   * listing's text can sway the answer. Never throws: an error, a timeout or an
   * answer that cannot be read means "event", 0.
   */
  async confirmVenueNotice(event: ClassificationInput): Promise<number> {
    try {
      const response = await anthropic.messages.create(
        {
          model: MODEL,
          max_tokens: 100,
          system: NOTICE_CONFIRM_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: buildNoticeConfirmPrompt(event) }],
        },
        { timeout: NOTICE_CONFIRM_TIMEOUT_MS, maxRetries: 0 }
      )
      const textContent = response.content.find((c) => c.type === 'text')
      if (!textContent || textContent.type !== 'text') return 0

      // One object, which the model sometimes follows with a sentence of
      // explanation. A second object anywhere makes the answer unreadable.
      const object = /^(\{[^{}]*\})[^{]*$/.exec(withoutCodeFence(textContent.text))?.[1]
      if (!object) return 0
      return noticeConfidenceOf(JSON.parse(object) as { isVenueNotice?: unknown; noticeConfidence?: unknown })
    } catch (error) {
      console.error('[Classifier] Could not confirm a venue notice, treating it as an event:', error)
      return 0
    }
  }

  /**
   * Classify events - throws on API error so caller can handle retry logic
   */
  async classifyWithFallback(events: ClassificationInput[]): Promise<ClassificationResult[]> {
    // No longer using fallback - let errors propagate for proper retry handling
    return await this.classifyBatch(events)
  }

  /**
   * Simple rule-based mapping of tags to genres (fallback)
   */
  private mapTagsToGenres(tags: string[]): CanonicalGenre[] {
    const tagMap: Record<string, CanonicalGenre> = {
      rock: 'rock',
      indie: 'indie',
      punk: 'punk',
      metal: 'metal',
      jazz: 'jazz',
      blues: 'blues',
      folk: 'folk',
      country: 'country',
      bluegrass: 'bluegrass',
      americana: 'americana',
      'singer-songwriter': 'singer-songwriter',
      acoustic: 'singer-songwriter',
      'hip-hop': 'hip-hop',
      rap: 'hip-hop',
      'r&b': 'r-and-b',
      rnb: 'r-and-b',
      soul: 'r-and-b',
      electronic: 'electronic',
      edm: 'electronic',
      techno: 'electronic',
      classical: 'classical',
      world: 'world',
      funk: 'funk',
      reggae: 'reggae',
      ska: 'reggae',
    }

    const genres = new Set<CanonicalGenre>()
    for (const tag of tags) {
      const normalized = tag.toLowerCase().trim()
      if (tagMap[normalized]) {
        genres.add(tagMap[normalized])
      }
    }
    return Array.from(genres)
  }
}

// Export singleton instance
export const classifier = new EventClassifier()
export default classifier
