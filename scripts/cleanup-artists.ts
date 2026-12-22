/**
 * One-time cleanup of artist links made by the old title patterns. Reads an export,
 * re-reads each event's lineup with the classifier's artist rules, and writes
 * review.csv and cleanup.sql. It never touches the database.
 *
 *   psql -At < scripts/cleanup-artists-export.sql > export.jsonl
 *   npx tsx scripts/cleanup-artists.ts export.jsonl out/ [--limit 300]
 *
 * Re-running with the same output folder resumes from out/lineups.json.
 */
import 'dotenv/config'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SpotifyMatchStatus } from '@prisma/client'
import anthropic from '../server/utils/anthropic'
import { MODELS } from '../server/services/llm/models'
import { ARTIST_RULES, PERFORMER_RULES } from '../server/services/classifier/prompts'
import { artistsInListing, canHaveArtists } from '../server/services/classifier/artists'
import type { EventType } from '../server/services/classifier/types'
import { nameConfidence } from '../server/services/artist-match/name-confidence'
import { slugify } from '../server/utils/html'
import { artistSlugVariants, pickKnownArtist } from '../server/utils/artist-linking'

interface ExportedEvent {
  type: 'event'
  id: string
  title: string
  description: string | null
  venue: string | null
  isMusic: boolean
  eventType: EventType
  createdAt: number
  submitted: boolean
  links: Array<{ id: string; slug: string; name: string }>
}
interface ExportedArtist {
  type: 'artist'
  id: string
  name: string
  slug: string
  spotifyName: string | null
  spotifyMatchStatus: SpotifyMatchStatus
  followed: boolean
}

const BATCH_SIZE = 20
const CONCURRENCY = 5

const [exportPath, outDir] = process.argv.slice(2)
if (!exportPath || !outDir) throw new Error('Usage: cleanup-artists.ts <export.jsonl> <out dir> [--limit N]')
const limitArg = process.argv.indexOf('--limit')
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity

// Links have no created date, but their cuid starts with one. The scraper linked
// artists seconds after saving an event and one backfill ran on 2025-12-08, so any
// other later link was added by a person.
const linkedAt = (id: string) => parseInt(id.slice(1, 9), 36)
const BACKFILL = [Date.parse('2025-12-08T01:00:00Z'), Date.parse('2025-12-08T02:00:00Z')] as const
const editedByHand = (event: ExportedEvent) =>
  event.submitted ||
  event.links.some(({ id }) => {
    const at = linkedAt(id)
    return at - event.createdAt > 60_000 && !(at >= BACKFILL[0] && at < BACKFILL[1])
  })

const listingKey = (e: ExportedEvent) =>
  JSON.stringify([e.title, e.description, e.venue, ...(e.isMusic ? [] : [e.eventType])])
const hasLineup = (e: ExportedEvent) => canHaveArtists(e.isMusic, e.eventType)

// Every event in a batch is music, or none is
async function readLineups(events: ExportedEvent[]): Promise<string[][]> {
  const isMusic = events[0]!.isMusic
  const response = await anthropic.messages.create({
    model: MODELS.classifier,
    max_tokens: 8192,
    system: `You list the performers at ${isMusic ? 'live music events' : 'local events that are not concerts'}.\n\n${isMusic ? ARTIST_RULES : PERFORMER_RULES}\n\nRespond with ONLY valid JSON, no markdown.`,
    messages: [
      {
        role: 'user',
        content: `${events
          .map((e, i) => `${i + 1}. Title: ${e.title}${isMusic ? '' : `\n   Type: ${e.eventType}`}\n   Venue: ${e.venue || 'Unknown'}\n   Description: ${e.description || 'None provided'}`)
          .join('\n\n')}\n\nRespond with a JSON array, one entry per event:\n[{ "event": 1, "artists": ["Headliner", "Opener"] }, ...]`,
      },
    ],
  })
  const text = response.content.find(c => c.type === 'text')?.text ?? ''
  const rows = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) as Array<{
    event: number
    artists: unknown
  }>
  return events.map((event, i) => {
    const row = rows.find(r => r.event === i + 1)
    if (!row) throw new Error(`No answer for "${event.title}"`)
    return artistsInListing(row.artists, event)
  })
}

const sql = (value: string) => `'${value.replace(/'/g, "''")}'`
const csv = (value: string) => `"${value.replace(/"/g, '""')}"`
const inserts = (table: string, rows: string[]) =>
  Array.from({ length: Math.ceil(rows.length / 500) }, (_, i) =>
    `INSERT INTO ${table} VALUES\n${rows.slice(i * 500, (i + 1) * 500).join(',\n')};`
  ).join('\n')

async function main() {
  mkdirSync(outDir!, { recursive: true })
  const rows = readFileSync(exportPath!, 'utf8').trim().split('\n').map(line => JSON.parse(line) as ExportedEvent | ExportedArtist)
  const allEvents = rows.filter((r): r is ExportedEvent => r.type === 'event')
  const handEdited = allEvents.filter(editedByHand)
  const skip = new Set(handEdited.map(e => e.id))
  const events = allEvents.filter(e => !skip.has(e.id)).slice(0, limit)

  const cachePath = join(outDir!, 'lineups.json')
  const lineups = new Map<string, string[]>(existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : [])
  const unread = [...new Map(events.filter(hasLineup).map(e => [listingKey(e), e])).values()].filter(
    e => !lineups.has(listingKey(e))
  )
  const batches = [unread.filter(e => e.isMusic), unread.filter(e => !e.isMusic)].flatMap(group =>
    Array.from({ length: Math.ceil(group.length / BATCH_SIZE) }, (_, i) =>
      group.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE)
    )
  )
  console.log(`${events.length} events, ${unread.length} listings to read in ${batches.length} batches`)

  let failed = 0
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let batch = batches.shift(); batch; batch = batches.shift()) {
        try {
          const results = await readLineups(batch)
          batch.forEach((event, i) => lineups.set(listingKey(event), results[i]!))
          writeFileSync(cachePath, JSON.stringify([...lineups]))
        } catch (error) {
          failed += batch.length
          console.error('Batch failed, its events are left as they are:', error instanceof Error ? error.message : error)
        }
      }
    })
  )

  const artists = new Map(
    rows.filter((r): r is ExportedArtist => r.type === 'artist').map(a => [a.slug, a])
  )
  // Artists that only exist because of the bad links are not worth reusing
  const trusted = new Set(
    [...artists.values()].filter(a => a.followed || ['VERIFIED', 'AUTO_MATCHED'].includes(a.spotifyMatchStatus)).map(a => a.slug)
  )
  const toArtist = (name: string): [string, string] => {
    const slug = slugify(name)
    const candidates = artistSlugVariants(name)
      .filter(variant => variant === slug || trusted.has(variant))
      .flatMap(variant => artists.get(variant) ?? [])
    const known = pickKnownArtist(name, candidates)
    return known ? [known.slug, known.name] : [slug, name]
  }

  const removed: string[] = []
  const added: string[] = []
  const review: string[] = ['change,type,title,before,after']
  const counts: Record<string, number> = {}

  for (const event of events) {
    const lineup = hasLineup(event) ? lineups.get(listingKey(event)) : []
    if (!lineup) continue
    const acts = lineup
      .map(toArtist)
      .filter(([slug], i, all) => slug.length >= 2 && all.findIndex(([other]) => other === slug) === i)
    const dropped = event.links.filter(l => !acts.some(([slug]) => slug === l.slug)).map(l => artists.get(l.slug))
    // People get alerts about artists they follow, even ones that are really a series
    if (dropped.some(a => a?.followed)) {
      counts.keptForFollowers = (counts.keptForFollowers ?? 0) + 1
      continue
    }
    // Someone confirmed this artist is real, so an empty lineup is more likely a miss
    if (hasLineup(event) && acts.length === 0 && dropped.some(a => a?.spotifyMatchStatus === 'VERIFIED')) continue
    if (acts.map(([slug]) => slug).join() === event.links.map(l => l.slug).join()) continue

    const change = !hasLineup(event) ? 'class, game or market' : acts.length === 0 ? 'now none' : event.links.length === 0 ? 'was none' : 'changed'
    counts[change] = (counts[change] ?? 0) + 1
    review.push([change, event.isMusic ? 'MUSIC' : event.eventType, event.title, event.links.map(l => l.name).join(' | '), acts.map(([, name]) => name).join(' | ')].map(csv).join(','))
    event.links.forEach(link => removed.push(`(${sql(link.id)})`))
    acts.forEach(([slug, name], i) => added.push(`(${sql(event.id)}, ${i + 1}, ${sql(slug)}, ${sql(name)})`))
  }

  const demoted = [...artists.values()]
    .filter(artist => artist.spotifyMatchStatus === 'AUTO_MATCHED' && artist.spotifyName)
    .map(artist => ({ ...artist, confidence: nameConfidence(artist.name, artist.spotifyName!) }))
    .filter(artist => artist.confidence < 0.9)

  writeFileSync(join(outDir!, 'review.csv'), review.join('\n') + '\n')
  writeFileSync(
    join(outDir!, 'cleanup.sql'),
    `\\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE old_link (id text PRIMARY KEY) ON COMMIT DROP;
CREATE TEMP TABLE new_link ("eventId" text, ord int, slug text, name text) ON COMMIT DROP;
CREATE TEMP TABLE fuzzy (id text PRIMARY KEY, confidence float) ON COMMIT DROP;
${inserts('old_link', removed)}
${inserts('new_link', added)}
${inserts('fuzzy', demoted.map(a => `(${sql(a.id)}, ${a.confidence.toFixed(3)})`))}

-- Artists losing a link are the only ones that may be deleted below
CREATE TEMP TABLE unlinked ON COMMIT DROP AS
  SELECT DISTINCT "artistId" AS id FROM event_artists WHERE id IN (SELECT id FROM old_link);
DELETE FROM event_artists WHERE id IN (SELECT id FROM old_link);

-- Skip events that were given artists, or deleted, after the export
DELETE FROM new_link n WHERE NOT EXISTS (SELECT 1 FROM events e WHERE e.id = n."eventId")
  OR EXISTS (SELECT 1 FROM event_artists ea WHERE ea."eventId" = n."eventId");

INSERT INTO artists (id, name, slug, "updatedAt")
SELECT 'c' || substr(md5(random()::text || slug), 1, 24), min(name), slug, now() AT TIME ZONE 'UTC'
FROM new_link GROUP BY slug ON CONFLICT (slug) DO NOTHING;

INSERT INTO event_artists (id, "eventId", "artistId", "order")
SELECT 'c' || substr(md5(random()::text || n."eventId" || a.id), 1, 24), n."eventId", a.id, n.ord
FROM new_link n JOIN artists a ON a.slug = n.slug;

UPDATE artists a SET "spotifyMatchStatus" = 'NEEDS_REVIEW', "spotifyMatchConfidence" = f.confidence, "updatedAt" = now() AT TIME ZONE 'UTC'
FROM fuzzy f WHERE a.id = f.id AND a."spotifyMatchStatus" = 'AUTO_MATCHED';

DELETE FROM artists a USING unlinked u WHERE a.id = u.id
  AND a."spotifyMatchStatus" <> 'VERIFIED' AND NOT a."isLocal"
  AND NOT EXISTS (SELECT 1 FROM event_artists x WHERE x."artistId" = a.id)
  AND NOT EXISTS (SELECT 1 FROM user_favorite_artists x WHERE x."artistId" = a.id)
  AND NOT EXISTS (SELECT 1 FROM artist_reviews x WHERE x."artistId" = a.id)
  AND NOT EXISTS (SELECT 1 FROM spotify_playlist_tracks x WHERE x."artistId" = a.id);

SELECT (SELECT count(*) FROM artists) AS artists, (SELECT count(*) FROM event_artists) AS links,
  (SELECT count(*) FROM artists WHERE "spotifyMatchStatus" = 'PENDING' AND EXISTS (SELECT 1 FROM event_artists ea JOIN events e ON e.id = ea."eventId" WHERE ea."artistId" = artists.id AND e."isMusic")) AS to_match_on_spotify;
COMMIT;
`
  )
  console.log({ handEditedSkipped: handEdited.length, failed, ...counts, linksRemoved: removed.length, linksAdded: added.length, spotifyMatchesToReview: demoted.length })
}

main()
