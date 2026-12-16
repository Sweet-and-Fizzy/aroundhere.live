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
import { CLASSIFICATION_SYSTEM_PROMPT, buildClassificationPrompt } from './prompts'

const MODEL = process.env.CLASSIFIER_MODEL || MODELS.classifier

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
      let jsonText = textContent.text.trim()
      if (jsonText.startsWith('```')) {
        jsonText = jsonText.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '')
      }

      const results = JSON.parse(jsonText) as ClassificationResult[]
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
    raw: Partial<ClassificationResult>,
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
