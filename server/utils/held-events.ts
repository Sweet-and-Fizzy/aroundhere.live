/**
 * Why a scraped listing is held for review. There is no column for it: a
 * listing that could not be classified is saved with the attempt limit and a
 * fixed low confidence, and anything else held was judged a venue notice.
 */

export const MAX_CLASSIFICATION_ATTEMPTS = 3
/** Saved on a listing that was defaulted to music after classification kept failing. */
export const UNCLASSIFIED_CONFIDENCE = 0.3

export type HeldReason = 'notice' | 'unclassified'

export function heldReason(event: { classificationAttempts: number; classificationConfidence: number | null }): HeldReason {
  return event.classificationAttempts >= MAX_CLASSIFICATION_ATTEMPTS && event.classificationConfidence === UNCLASSIFIED_CONFIDENCE
    ? 'unclassified'
    : 'notice'
}
