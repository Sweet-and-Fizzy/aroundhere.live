/**
 * Event classification utilities
 * Classifies unclassified events using the AI classifier service
 * Also generates embeddings for semantic similarity search
 */

import type { PrismaClient } from '@prisma/client'
import { classifier } from '../services/classifier'
import type { ClassificationInput, ClassificationResult } from '../services/classifier/types'
import { generateEmbeddings, buildEventEmbeddingText } from '../services/embeddings'
import { deliverSlackNotification, sendSlackNotification } from '../services/notifications'
import { linkArtists } from '../utils/artist-linking'
import { MAX_CLASSIFICATION_ATTEMPTS, UNCLASSIFIED_CONFIDENCE } from '../utils/held-events'
import { describeListing, noticeNoteBlocks } from '../utils/held-notice-note'
import type { NoticeNoteItem } from '../utils/held-notice-note'

const BATCH_SIZE = 20
const SUMMARY_BACKFILL_LIMIT = 100
// A listing is held only when the classifier calls it a venue notice at the top
// of its own scale ("very clear"), first among its batch and then again on its
// own. Its scores move a little from run to run, and at 0.8 a real listing was
// held, so anything less sure stays listed. See scripts/eval-venue-notices.ts.
export const NOTICE_HOLD_CONFIDENCE = 0.9
// The most listings one run may hide. Notices are rare: most closures are
// dropped before they are saved, and a holiday week brings a handful from a few
// venues. More than this in one run is more likely a wrong answer than real, so
// the run then hides nothing and asks a person to look.
export const MAX_NOTICE_HOLDS_PER_RUN = 10
// The most listings one run will check a second time, two full batches' worth,
// so a run's extra model calls stay bounded. Nominees beyond this are not
// checked and stay listed.
export const MAX_NOTICE_NOMINATIONS_PER_RUN = 40
// Second checks run this many at a time. With the ten-second limit on each, a
// full run of them adds at most 40 / 5 x 10 s = 80 s when the model does not answer.
const NOTICE_CHECKS_AT_ONCE = 5

type EventForClassification = {
  id: string
  title: string
  description: string | null
  genres: string[]
  venue: { name: string } | null
}

/** A listing its batch called a venue notice. */
type NoticeNominee = NoticeNoteItem & { description: string | null; venueKey: string; batchConfidence: number }

/** A listing judged a venue notice twice: among its batch, then on its own. */
type ConfirmedNotice = NoticeNominee & { aloneConfidence: number }

/** The listings one classification run has nominated, by id, so each counts once. */
type NoticeNominees = Map<string, NoticeNominee>

type PendingEvent = EventForClassification & {
  slug: string
  startsAt: Date
  venueId: string | null
  reviewStatus: string
  reviewedAt: Date | null
  submittedById: string | null
}

/**
 * Classify a single event by ID (used when approving community submissions)
 */
export async function classifySingleEvent(
  prisma: PrismaClient,
  eventId: string
): Promise<void> {
  const eventRecord = await prisma.event.findUnique({
    where: { id: eventId },
    include: { venue: { select: { name: true } } },
  })
  if (!eventRecord) return

  const input: ClassificationInput = {
    id: eventRecord.id,
    title: eventRecord.title,
    description: eventRecord.description,
    venueName: eventRecord.venue?.name,
    existingTags: eventRecord.genres,
  }

  try {
    const results = await classifier.classifyWithFallback([input])
    const result = results[0]
    if (!result) return

    // Generate embedding if it's a music event
    let embedding: number[] | null = null
    if (result.isMusic) {
      try {
        const text = buildEventEmbeddingText({
          title: eventRecord.title,
          description: eventRecord.description,
          canonicalGenres: result.canonicalGenres,
          eventType: result.eventType,
        })
        const embeddings = await generateEmbeddings([text])
        embedding = embeddings[0] || null
      } catch (err) {
        console.error('[Classify] Failed to generate embedding for single event:', err)
      }
    }

    if (embedding) {
      await prisma.$executeRawUnsafe(
        `UPDATE events SET
          "isMusic" = $1,
          "eventType" = $2,
          "canonicalGenres" = $3,
          "summary" = $4,
          "classifiedAt" = $5,
          "classificationConfidence" = $6,
          embedding = $7::vector
        WHERE id = $8`,
        result.isMusic,
        result.eventType,
        result.canonicalGenres,
        result.summary,
        new Date(),
        result.confidence,
        `[${embedding.join(',')}]`,
        result.eventId
      )
    } else {
      await prisma.event.update({
        where: { id: result.eventId },
        data: {
          isMusic: result.isMusic,
          eventType: result.eventType,
          canonicalGenres: result.canonicalGenres,
          summary: result.summary,
          classifiedAt: new Date(),
          classificationConfidence: result.confidence,
        },
      })
    }

    await linkArtists(prisma, result.eventId, result.artists)

    console.log(`[Classify] Single event classified: "${eventRecord.title}" → ${result.isMusic ? 'music' : 'non-music'}, type=${result.eventType}, genres=${result.canonicalGenres.join(',')}`)
  } catch (error) {
    console.error(`[Classify] Failed to classify single event "${eventRecord.title}":`, error)
    // Don't throw - approval should still succeed even if classification fails
    // Fall back to isMusic: true so the event at least shows up
    await prisma.event.update({
      where: { id: eventId },
      data: { isMusic: true, eventType: 'MUSIC', classificationConfidence: 0.3 },
    })
    console.warn(`[Classify] Defaulted event "${eventRecord.title}" to music after classification failure`)
  }
}

/**
 * Classify a batch of events and save the results (classification, summary,
 * and embeddings for music events). Throws if the classifier fails.
 */
async function classifyAndSave(
  prisma: PrismaClient,
  events: EventForClassification[],
  onAnswer?: (results: ClassificationResult[]) => void
): Promise<ClassificationResult[]> {
  const inputs: ClassificationInput[] = events.map((e) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    venueName: e.venue?.name,
    existingTags: e.genres,
  }))

  const results = await classifier.classifyWithFallback(inputs)
  // Before any row is written: saving can fail partway, and the answer is still wanted
  onAnswer?.(results)

  // Build embedding texts for events that are music (we care about similarity for music events)
  const musicResults = results.filter(r => r.isMusic && events.some(e => e.id === r.eventId))
  const embeddingTexts = musicResults.map(result => {
    const event = events.find(e => e.id === result.eventId)!
    return buildEventEmbeddingText({
      title: event.title,
      description: event.description,
      canonicalGenres: result.canonicalGenres,
      eventType: result.eventType,
    })
  })

  // Generate embeddings in batch
  let embeddings: number[][] = []
  if (embeddingTexts.length > 0) {
    try {
      embeddings = await generateEmbeddings(embeddingTexts)
      console.log(`[Classify] Generated ${embeddings.length} embeddings`)
    } catch (embeddingError) {
      console.error('[Classify] Failed to generate embeddings:', embeddingError)
      // Continue without embeddings - they can be backfilled later
    }
  }

  // Update events with classification and embeddings
  for (let i = 0; i < results.length; i++) {
    const result = results[i]
    if (!result) continue
    const musicIndex = musicResults.findIndex(r => r.eventId === result.eventId)
    const embedding = musicIndex >= 0 && embeddings[musicIndex]
      ? embeddings[musicIndex]
      : null

    // Use raw SQL to update embedding since Prisma doesn't support vector type
    if (embedding) {
      await prisma.$executeRawUnsafe(
        `UPDATE events SET
          "isMusic" = $1,
          "eventType" = $2,
          "canonicalGenres" = $3,
          "summary" = $4,
          "classifiedAt" = $5,
          "classificationConfidence" = $6,
          embedding = $7::vector
        WHERE id = $8`,
        result.isMusic,
        result.eventType,
        result.canonicalGenres,
        result.summary,
        new Date(),
        result.confidence,
        `[${embedding.join(',')}]`,
        result.eventId
      )
    } else {
      await prisma.event.update({
        where: { id: result.eventId },
        data: {
          isMusic: result.isMusic,
          eventType: result.eventType,
          canonicalGenres: result.canonicalGenres,
          summary: result.summary,
          classifiedAt: new Date(),
          classificationConfidence: result.confidence,
        },
      })
    }

    await linkArtists(prisma, result.eventId, result.artists)
  }

  return results
}

/**
 * Note the listings a batch called venue notices ("Christmas hours", a
 * closure). The batch answer only nominates, because text in one listing can
 * reach the others' answers there. Only a public listing nobody has reviewed or
 * submitted can be nominated.
 */
function nominateNotices(events: PendingEvent[], results: ClassificationResult[], nominees: NoticeNominees): void {
  for (const result of results) {
    if (!(result.noticeConfidence >= NOTICE_HOLD_CONFIDENCE)) continue
    const event = events.find(e => e.id === result.eventId)
    if (!event || nominees.has(event.id)) continue
    if (event.reviewStatus !== 'APPROVED' || event.reviewedAt || event.submittedById) continue

    const nominee: NoticeNominee = {
      id: event.id,
      title: event.title,
      slug: event.slug,
      startsAt: event.startsAt,
      venueName: event.venue?.name,
      description: event.description,
      venueKey: event.venueId ?? event.venue?.name ?? '',
      batchConfidence: result.noticeConfidence,
    }
    nominees.set(event.id, nominee)
    console.log(`[Classify] Nominated as venue notice: ${describeListing(nominee)}, batch ${nominee.batchConfidence}`)
  }
}

/**
 * Which nominees get a second check when there are more than the run will
 * check: one from each venue, soonest first, then a second from each, and so
 * on. Many nominations at one venue, or in one batch, cannot use up the checks
 * before every other venue has had one.
 */
function nomineesToCheck(nominees: NoticeNominee[]): NoticeNominee[] {
  const byVenue = new Map<string, NoticeNominee[]>()
  for (const n of [...nominees].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    byVenue.set(n.venueKey, [...(byVenue.get(n.venueKey) ?? []), n])
  }
  const chosen: NoticeNominee[] = []
  for (let turn = 0; chosen.length < Math.min(nominees.length, MAX_NOTICE_NOMINATIONS_PER_RUN); turn++) {
    for (const atVenue of byVenue.values()) {
      const next = atVenue[turn]
      if (next && chosen.length < MAX_NOTICE_NOMINATIONS_PER_RUN) chosen.push(next)
    }
  }
  return chosen
}

/**
 * Judge each chosen nominee again in a request holding that listing alone, a
 * few at a time. Returns the ones still judged a notice. A check that fails
 * means "not a notice".
 */
async function confirmNominees(chosen: NoticeNominee[]): Promise<ConfirmedNotice[]> {
  const confirmed: ConfirmedNotice[] = []
  for (let i = 0; i < chosen.length; i += NOTICE_CHECKS_AT_ONCE) {
    await Promise.all(chosen.slice(i, i + NOTICE_CHECKS_AT_ONCE).map(async (n) => {
      let aloneConfidence = 0
      try {
        aloneConfidence = await classifier.confirmVenueNotice({
          id: n.id,
          title: n.title,
          description: n.description,
          venueName: n.venueName ?? undefined,
        })
      } catch (error) {
        console.error(`[Classify] Second check failed for ${describeListing(n)}:`, error)
      }

      if (aloneConfidence >= NOTICE_HOLD_CONFIDENCE) {
        confirmed.push({ ...n, aloneConfidence })
        console.log(`[Classify] Confirmed as venue notice: ${describeListing(n)}, batch ${n.batchConfidence}, alone ${aloneConfidence}`)
      } else {
        console.log(`[Classify] Not held, second check disagreed: ${describeListing(n)}, batch ${n.batchConfidence}, alone ${aloneConfidence}`)
      }
    }))
  }
  return confirmed
}

/**
 * Check a run's nominees a second time, hide the ones confirmed by flagging
 * them for review, and tell the admins at once. A run that confirmed an unusual
 * number hides none of them: a wrong answer must not be able to empty the
 * listings. A listing someone reviewed or held meanwhile is left alone.
 */
async function settleNoticeHolds(prisma: PrismaClient, nominees: NoticeNominees): Promise<void> {
  if (nominees.size === 0) return
  const scores = (n: ConfirmedNotice) => `batch ${n.batchConfidence}, alone ${n.aloneConfidence}`

  const chosen = nomineesToCheck([...nominees.values()])
  const unchecked = [...nominees.values()].filter(n => !chosen.includes(n))
  for (const n of unchecked) {
    console.log(`[Classify] Not held, not checked a second time (too many in this run): ${describeListing(n)}, batch ${n.batchConfidence}`)
  }
  const confirmed = await confirmNominees(chosen)

  // Said in every note from a run that nominated more than it checks
  const flood = unchecked.length > 0
    ? ` ${nominees.size} were nominated in this run, which is unusual. ${chosen.length} were checked a second time. The other ${unchecked.length} were not checked and are still listed.`
    : ''

  if (confirmed.length > MAX_NOTICE_HOLDS_PER_RUN) {
    for (const n of confirmed) {
      console.log(`[Classify] Not held, too many in this run: ${describeListing(n)}, ${scores(n)}`)
    }
    await sendNoticeNote(
      `${confirmed.length} calendar entries looked like venue notices in one run, which is unusual. Nothing was hidden.`,
      `These looked like notices both times they were checked. They are all still in the public listings.${flood}`,
      confirmed
    )
    return
  }

  const held: ConfirmedNotice[] = []
  for (const n of confirmed) {
    const { count } = await prisma.event.updateMany({
      where: { id: n.id, reviewStatus: 'APPROVED', reviewedAt: null },
      data: { reviewStatus: 'FLAGGED' },
    })
    if (count > 0) {
      held.push(n)
      console.log(`[Classify] Held as venue notice: ${describeListing(n)}, ${scores(n)}`)
    } else {
      console.log(`[Classify] Not held, reviewed or held meanwhile: ${describeListing(n)}, ${scores(n)}`)
    }
  }

  if (held.length > 0) {
    const count = `${held.length} calendar ${held.length === 1 ? 'entry' : 'entries'}`
    await sendNoticeNote(
      `Held ${count} that ${held.length === 1 ? 'looks like a venue notice' : 'look like venue notices'}`,
      `Hidden from the public listings until someone reviews them. To put one back, open it while signed in as an admin and press "Show this event".${flood}`,
      held
    )
  } else if (flood) {
    await sendNoticeNote(
      'An unusual number of calendar entries were nominated as venue notices in one run. Nothing was hidden.',
      `None of the ones checked a second time looked like a notice.${flood}`,
      []
    )
  }
}

/** Post a note about held listings, and keep a record in the log when Slack does not take it. */
async function sendNoticeNote(headline: string, intro: string, items: NoticeNoteItem[]): Promise<void> {
  const siteUrl = process.env.NUXT_PUBLIC_SITE_URL || 'https://aroundhere.live'
  const blocks = noticeNoteBlocks({
    headline,
    intro: `${intro}\n<${siteUrl}/admin/events/held|All held listings>`,
    items,
    siteUrl,
  })
  const delivered = await deliverSlackNotification(headline, blocks)
  if (!delivered) {
    console.error(`[Classify] Slack note not delivered. ${headline}: ${items.map(describeListing).join('; ') || 'no listings'}`)
  }
}

/**
 * Classify every pending event, a batch at a time, adding the listings each
 * batch calls venue notices to `nominees`.
 */
async function classifyInBatches(
  prisma: PrismaClient,
  nominees: NoticeNominees
): Promise<{ totalClassified: number; totalMusic: number; totalFailed: number }> {
  let totalClassified = 0
  let totalMusic = 0
  let totalFailed = 0

  // Scraped listings first, then submitted ones in requests of their own, so
  // text anyone can submit is never in the same request as a venue's listings
  for (const submittedById of [null, { not: null }]) while (true) {
    const unclassified = await prisma.event.findMany({
      where: {
        isMusic: null,
        submittedById,
        startsAt: { gte: new Date() },
        classificationAttempts: { lt: MAX_CLASSIFICATION_ATTEMPTS },
      },
      include: {
        venue: { select: { name: true } },
      },
      take: BATCH_SIZE,
    })

    if (unclassified.length === 0) {
      break
    }

    console.log(`[Classify] Processing batch of ${unclassified.length} events...`)

    try {
      const results = await classifyAndSave(prisma, unclassified, answer => nominateNotices(unclassified, answer, nominees))

      const musicCount = results.filter((r) => r.isMusic).length
      totalClassified += results.length
      totalMusic += musicCount
      console.log(`[Classify] Batch done: ${results.length} classified (${musicCount} music)`)

      // An event left out of the answer counts as a failed attempt, or it would be asked about for ever
      const answered = new Set(results.map(r => r.eventId))
      const leftOut = unclassified.filter(e => !answered.has(e.id)).map(e => e.id)
      if (leftOut.length > 0) {
        console.warn(`[Classify] ${leftOut.length} events left out of the answer`)
        await prisma.event.updateMany({
          where: { id: { in: leftOut } },
          data: { classificationAttempts: { increment: 1 } },
        })
      }
    } catch (error) {
      console.error('[Classify] Batch failed:', error)

      // Increment attempt counter for all events in this batch
      const eventIds = unclassified.map(e => e.id)
      await prisma.event.updateMany({
        where: { id: { in: eventIds } },
        data: { classificationAttempts: { increment: 1 } },
      })
      totalFailed += eventIds.length

      // Continue with next batch instead of stopping entirely
    }
  }

  return { totalClassified, totalMusic, totalFailed }
}

/**
 * Classify all pending (unclassified) events in batches
 * Returns the total number of events classified
 */
export async function classifyPendingEvents(
  prisma: PrismaClient
): Promise<{ total: number; music: number; nonMusic: number; failed: number }> {
  const nominees: NoticeNominees = new Map()
  let totals: Awaited<ReturnType<typeof classifyInBatches>>
  try {
    totals = await classifyInBatches(prisma, nominees)
  } finally {
    // A run that fails partway still settles what it nominated before it fails
    await settleNoticeHolds(prisma, nominees).catch(error =>
      console.error('[Classify] Could not settle venue notice holds:', error))
  }
  const { totalClassified, totalMusic } = totals
  let { totalFailed } = totals

  if (totalClassified > 0) {
    console.log(`[Classify] Complete: ${totalClassified} total (${totalMusic} music, ${totalClassified - totalMusic} non-music)`)
  }

  // Handle events that have hit max attempts - default to showing them
  const stuckEvents = await prisma.event.findMany({
    where: {
      isMusic: null,
      classificationAttempts: { gte: MAX_CLASSIFICATION_ATTEMPTS },
      startsAt: { gte: new Date() },
    },
    select: { id: true, title: true, sourceUrl: true },
  })

  if (stuckEvents.length > 0) {
    // Default stuck events to isMusic: true so they still show up
    // Mark with low confidence and NEEDS_REVIEW status for manual check
    await prisma.event.updateMany({
      where: { id: { in: stuckEvents.map(e => e.id) } },
      data: {
        isMusic: true,
        eventType: 'MUSIC',
        classificationConfidence: UNCLASSIFIED_CONFIDENCE,
        classifiedAt: new Date(),
        reviewStatus: 'FLAGGED',
      },
    })

    console.warn(`[Classify] ${stuckEvents.length} events defaulted to music after max attempts`)

    // Send notification about events that needed manual defaulting
    await sendSlackNotification(
      '⚠️ Event Classification Issues',
      [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: [
              `⚠️ *Event Classification Issues*`,
              '',
              `${stuckEvents.length} events failed classification ${MAX_CLASSIFICATION_ATTEMPTS} times and were defaulted to "music":`,
              '',
              ...stuckEvents.slice(0, 10).map(e => `• <${e.sourceUrl}|${e.title}>`),
              stuckEvents.length > 10 ? `• ... and ${stuckEvents.length - 10} more` : '',
            ].filter(Boolean).join('\n'),
          },
        },
      ]
    )

    totalFailed += stuckEvents.length
  }

  await backfillMissingSummaries(prisma)

  return {
    total: totalClassified,
    music: totalMusic,
    nonMusic: totalClassified - totalMusic,
    failed: totalFailed,
  }
}

/**
 * Re-classify upcoming events that were classified before they had a
 * description. The classifier only writes a summary when there's a description,
 * so a description that arrives later (a scraper fix, a venue updating its page)
 * would otherwise never get one. Events stay visible while this runs. Each one
 * gets at most MAX_CLASSIFICATION_ATTEMPTS tries. Returns the number of summaries written.
 */
export async function backfillMissingSummaries(prisma: PrismaClient): Promise<number> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM events
    WHERE "isMusic" IS NOT NULL
      AND summary IS NULL
      AND "isCancelled" = false
      AND "startsAt" >= NOW()
      AND length(coalesce(description, '')) >= 40
      AND "classificationAttempts" < ${MAX_CLASSIFICATION_ATTEMPTS}
    ORDER BY "startsAt"
    LIMIT ${SUMMARY_BACKFILL_LIMIT}
  `
  if (rows.length === 0) return 0

  const events = await prisma.event.findMany({
    where: { id: { in: rows.map(r => r.id) } },
    include: { venue: { select: { name: true } } },
  })

  let written = 0
  for (let i = 0; i < events.length; i += BATCH_SIZE) {
    const batch = events.slice(i, i + BATCH_SIZE)
    let unsummarized = batch.map(e => e.id)
    try {
      const results = await classifyAndSave(prisma, batch)
      const summarized = new Set(results.filter(r => r.summary).map(r => r.eventId))
      written += summarized.size
      unsummarized = unsummarized.filter(id => !summarized.has(id))
    } catch (error) {
      console.error('[Classify] Summary backfill batch failed:', error)
    }
    if (unsummarized.length > 0) {
      await prisma.event.updateMany({
        where: { id: { in: unsummarized } },
        data: { classificationAttempts: { increment: 1 } },
      })
    }
  }

  console.log(`[Classify] Summary backfill: ${written} of ${events.length} events summarized`)
  return written
}
