# Artist matching: design

Date: 2026-12-18. Status: awaiting approval. Reviewed by a builder check and an adversarial review; revised after both.

## Why

Artists on aroundhere.live are matched to Spotify so their songs can go into the
site's playlists, and to MusicBrainz for tags and links. Both matchers decide on
the spelling of the name alone. That puts wrong songs in public playlists and
leaves a review list too long to work through (722 artists, 179 of them with an
upcoming music show). Fixing individual artists by hand doesn't change this, so
the matchers themselves need better evidence.

## What we found (2026-12-17, production lookups)

- Spotify's API now returns only name, images and link for an artist. Genres,
  popularity, followers, top tracks and related artists are gone or refused
  (403). Still available: an artist's albums (`/artists/{id}/albums`), album
  contents (`/albums?ids=`, `/albums/{id}/tracks`), and search (limit 10 at
  most; 50 is refused with 400).
- Songs are chosen by name, not by artist. `getPopularTracks` searches
  `artist:"<name>"` and keeps any track whose artist has the same name. Katie
  Porter was matched to the right artist (experimental albums that fit the
  Epsilon Spires show) but got audiobook chapters from another Katie Porter.
  Only 1 of the 10 search results was by the matched ID.
- Shared names are visible in search results and ignored: two "Katie Porter",
  two "Omega" in the top 5, three "Lori McKenna". The first exact name wins.
- A unique exact name can still be the wrong act, and one-word names are the
  likeliest to collide. ("Bunnies" first looked like an example, because its
  one stored song was from the *Sing* film soundtrack. The 2026-12-18 trial
  showed the matched artist's own releases are a band's, so that match is
  probably right and Spotify has filed the soundtrack song under the same ID.)
- MusicBrainz matching is looser than Spotify's (`calculateNameSimilarity` in
  `server/services/musicbrainz/index.ts`). "Rev Tor Band" (Berkshires) was
  auto-matched to "TOR BAND" (Belarus); "Cartoon" to "Cartoons" (Denmark).
  MusicBrainz returns type, area and a disambiguation line that we don't use.
- MusicBrainz lists a Spotify artist link for about half the artists we match
  there (17 of 33 sampled; 15 agreed with our Spotify match, 2 differed). Our
  code drops that link. Coverage is thin: about a third of artists with
  upcoming shows are matched on MusicBrainz.
- The MusicBrainz job works oldest-first (354 artists with upcoming shows are
  still waiting) and doesn't retry; 20 of 50 lookups failed with 503 on
  2026-12-17.
- Scale: 1,920 automatic Spotify matches (523 with an upcoming music show),
  722 in review (179 upcoming), 286 verified by hand. About 2,400 past-only
  artists are still unmatched and are handled 50 a night.

A read-only trial on 2026-12-18 checked the stored songs of 20 artists taken
at random from the playlists: 1 of the 20 had a song by a different artist of
the same name (Dragpath), 79 of 80 songs were right. Wrong songs from name
picking are real but uncommon.

## Goals

1. Songs in a playlist are by the artist we matched. Existing playlists are
   corrected first, within days, not at the pace of the full re-check.
2. A match is accepted automatically only when there is evidence beyond the
   name, or the name is unlikely to be shared.
3. The review list holds only cases a person needs to decide, each with the
   reason it is there.
4. MusicBrainz matching uses the same name scoring and feeds the Spotify
   decision where it can.
5. Existing matches are re-checked under the new rules, upcoming shows first.
6. Nothing from an unapproved match is shown publicly: no Spotify player, no
   MusicBrainz bio, tags or links.

## Accepted limits

- A wrong act with a unique name of two or more words ("The Drifters" as a
  local cover band) is still accepted automatically unless the tribute rule
  fires. Catching these means checking every match (approach C), which was
  turned down on cost.
- How often the AI answers "unsure" for small local acts is not known. Show
  details are often just a title and venue, and a real local act's releases
  may say little. If most come back unsure, the review list will not shrink.
  The dry run measures this before anything is switched on (see Testing).

## Non-goals

- Changing how playlists are built or ordered (`playlist-sync.ts`), other than
  through better input.
- Redesigning the admin review page. It gains one line of text per artist.
- Re-checking matches a person verified by hand (their songs are still
  re-picked by ID).
- Getting genres or popularity for Spotify artists from elsewhere.
- Fixing the New Haven playlist (owned by a different Spotify account).

## Anti-goals

- An AI acceptance with no saved reason. Every AI decision must be auditable.
- Burning the Spotify quota. A refusal still stops the batch at once
  (`SpotifyRateLimitError`), and nightly volume stays near today's.
- Emptying the playlists during the re-check. A re-check that fails or is only
  unsure must leave the artist in the playlists (section 6).

## Constraints

- Spotify quota is unknown and was exhausted on 2026-12-15 by about 425
  artists in a day at 2 calls each. Budget in calls, not artists.
- MusicBrainz allows about one request a second and is often busy.
- Cron: Spotify match 05:00, MusicBrainz 05:30, playlist sync 06:00 Eastern.
- Claude is already used through `server/utils/anthropic.ts`; model ids live
  in `server/services/llm/models.ts` and failures go through
  `reportModelFailure` / `reportProviderFailure`.
- Production data changes outside migrations are run by Andrew.

## Approaches considered

**A. Rules only.** Shared name or a disagreement between services goes to
review. Simple and free, but the review list grows and it is already too long.

**B. Rules plus an AI check on doubtful matches (chosen).** Doubtful cases are
judged by Claude from our show details and each candidate's releases. Accepts
only on a clear fit; otherwise review. Keeps the list short at a few extra
lookups per doubtful artist.

**C. AI check on every match.** Catches the rare wrong unique name, but about
doubles Spotify lookups for every artist under an unknown quota, mostly to
confirm matches that were right.

Andrew chose B on 2026-12-17, and asked for MusicBrainz improvements to be
included if they fit.

## Design

### 1. Songs by artist ID

`getPopularTracks(artistId, count, name)` returns only tracks whose `artists`
include `artistId`.

1. Search tracks `artist:"<name>"` (limit 10, as now; results are in Spotify's
   relevance order, the only popularity signal left). Keep those by the ID.
2. If fewer than `count`, fetch the artist's albums and singles (newest first,
   one call), then their tracks in one `/albums?ids=` call (up to 20 albums),
   and fill from tracks by the ID, skipping duplicates by name.

The name-equality fallback is removed. An artist with no tracks by their ID
gets none. Cost: 1 call when the search is enough, 3 when not.

Cached songs hold no artist IDs, so the songs already stored cannot be filtered
in place; they have to be fetched again. Two consequences:

- **First pass.** Before anything else, the nightly job re-picks songs for
  every artist currently in a playlist (179 on 2026-12-18), then for the other
  approved artists with an upcoming music show (556 in all). Songs only; the
  match is not judged. This is step 1a of the queue in section 6 and takes a
  few nights within the call budget, or one manual batch.
- **Empty is an answer.** `playlist-sync.ts` fetches songs during the 06:00
  sync whenever an artist's cached list is empty. With songs by ID, empty is
  a normal result, and that fetch would repeat every night outside the
  budget. Sync will fetch only when `spotifyTracksUpdatedAt` is null (never
  fetched); an empty list with a date is left alone until the weekly refresh.

If a song re-pick fails for a reason other than the quota, the artist's stored
songs are left exactly as they were. The attempt is dated, so the queue (oldest
attempt first) moves on and an artist that keeps failing, such as one deleted
from Spotify, cannot hold up the rest.

### 2. When a Spotify match is doubtful

Search asks for 10 candidates (was 5). Name scoring (`nameConfidence`) is
unchanged. A best candidate at 0.9 or above is **doubtful** when any of:

- another candidate also scores 0.9 or above (shared name);
- our artist name is a single word (my call: one-word names collide most, and
  the Bunnies case shows Spotify may list only one of them. 109 of the 523
  upcoming automatic matches are one word);
- the artist's MusicBrainz match lists a different Spotify artist;
- the tribute rule fires (today these go straight to review; now they are
  judged, since "Slip-Not" against Slipknot is an easy call).

A doubtful match goes to the AI check. A match that is not doubtful is accepted
as today. Best candidates between 0.5 and 0.9 go to the AI check too when the
artist has an upcoming music show, otherwise to review as today (my call: the
check is worth its cost where it affects a playlist).

When MusicBrainz lists the same Spotify artist we picked, the match is accepted
without the AI check and noted as confirmed by MusicBrainz. This counts only
when all of these hold, because an old loose MusicBrainz match proves nothing
("Rev Tor Band" and TOR BAND agree on both services and are both wrong):

- the Spotify candidate's name score is 0.9 or above;
- our artist name is more than one word;
- the MusicBrainz match is `VERIFIED`, or is `AUTO_MATCHED` and was made or
  re-checked under the new rules (`musicbrainzMatchCheckedAt` set). Under the
  new rules an automatic MusicBrainz match means the same name and no other
  candidate sharing it (section 5), so no extra column is needed to tell.

For one-word names, and whenever the conditions are not met, what MusicBrainz
says is passed to the AI check as evidence instead.

A Spotify match never waits for MusicBrainz. If the MusicBrainz side is not
ready, the Spotify rules run without it. Early on this shortcut will rarely
fire, since Spotify runs at 05:00 before MusicBrainz at 05:30 and MusicBrainz
has its own backlog.

### 2a. Call budget

The jobs count Spotify calls, not just artists. Today's nightly run makes about
100 (50 artists, 2 each). Under this design an artist costs 2 to 4 calls when
not doubtful and up to about 8 when doubtful (1 search, up to 4 candidate
release lookups, 1 to 3 for songs).

- Nightly match: stops starting new artists after 200 calls or 50 artists,
  whichever comes first (my call; a `maxCalls` parameter overrides it for
  manual batches, default 200).
- Candidate release lookups (one call each) are made only for candidates
  scoring 0.9 or above, plus the single best one below that, four at most.
- The 06:00 playlist sync makes no Spotify search calls except for artists
  never fetched (section 1).
- The Sunday song refresh picks songs by ID too (1 to 3 calls each), is capped
  at 300 calls, and stops on a rate-limit refusal instead of carrying on.

### 3. The AI check

One module, `server/services/artist-match/judge.ts`, used by the Spotify
matcher only. Input:

- our artist name;
- up to three of their music events, upcoming first: title, venue, town, date,
  canonical genres, summary or the first part of the description, other acts
  on the bill;
- each candidate (at most 4, those at 0.5 or above): name, link, and evidence
  lines. For Spotify: up to 10 release titles with year and type, from one
  albums call per candidate. No track titles: they would cost a further call
  per candidate. A candidate with no releases says so;
- what MusicBrainz says, when the artist has a match there: name, type, area,
  disambiguation, top tags, and which candidate its Spotify link points at.

Output, as JSON: `verdict` (`accept`, `none`, `unsure`), the chosen candidate
id, and a one-sentence `reason`. The prompt tells it to accept only when the
releases clearly fit the show, to answer `none` only when every candidate
clearly belongs to someone else, and otherwise `unsure`. An answer that names a
candidate not in the list, or cannot be parsed, counts as `unsure`.

- `accept` → `AUTO_MATCHED` with that candidate.
- `none` → `NO_MATCH` (my call: for small local acts this is usually the true
  answer, and sending them to review would refill the list. The reason is
  saved and these can be listed in the admin).
- `unsure` → `NEEDS_REVIEW` with the best name candidate, as today.
- The AI call itself fails (outage, overload, timeout) → nothing is written.
  The artist stays pending, or un-re-checked, and is tried again the next
  night. One bad night must not push 50 artists into review. The existing
  model and provider failure alerts fire, and the Slack summary counts these.

Model: a new `MODELS.artistMatch` entry, the same Haiku model the classifier
uses, so the daily model check covers it.

### 4. What gets saved

New `Artist` columns (one migration):

- `spotifyMatchSource`: `name`, `ai`, `musicbrainz` or `manual`.
- `spotifyMatchNote`: the reason, e.g. "Shared name. Releases are ambient
  clarinet, fits the Epsilon Spires bill."
- `spotifyMatchCheckedAt`: when the new rules last looked at this artist. Null
  means not yet re-checked.
- `spotifyMatchFlagged`: a re-check was unsure; the match stands but needs a
  look (section 6).
- `musicbrainzName`: the matched MusicBrainz name.
- `musicbrainzSpotifyId`: the Spotify artist ID MusicBrainz lists, if any.
- `musicbrainzMatchNote`, `musicbrainzMatchCheckedAt`: the same for
  MusicBrainz.

Manual actions in the admin set source `manual` and a checked-at date.
`resetArtistMatch`, `markArtistNoMatch` and `manuallyMatchArtist` (and the
MusicBrainz equivalents) clear the note, source, flag and checked-at they
replace, so a reset artist never looks already re-checked.

**Public pages read status, not just IDs.** `server/api/artists/by-slug` and
`app/pages/artists/[slug].vue` show the Spotify player from `spotifyId` and
the MusicBrainz bio, tags and link from their fields without looking at
status, so artists in review show a possibly wrong player and bio today. The
API will return the Spotify fields only when the Spotify status is
`AUTO_MATCHED` or `VERIFIED`, and the MusicBrainz fields only when the
MusicBrainz status is. The plan must check for other public readers (event
pages, search, structured data) and gate them the same way.

### 5. MusicBrainz

Rules only in this round, no AI check (changed after review: the shared name
scoring already stops both known failures, MusicBrainz data is sparse, and a
second prompt to tune is not worth it yet).

- Use the shared `nameConfidence` (moved to `server/services/artist-match/`)
  in place of `calculateNameSimilarity`, so only the same name reaches 0.9.
  "Rev Tor Band" / "TOR BAND" and "Cartoon" / "Cartoons" score 0.89.
- Ask for 10 candidates. Outcomes:
  - best candidate at 0.9 or above and no other candidate at 0.9 or above →
    `AUTO_MATCHED`;
  - best at 0.9 or above but the name is shared → `NEEDS_REVIEW`;
  - best between 0.5 and 0.9 → `NEEDS_REVIEW`;
  - below 0.5 or no results → `NO_MATCH`.
- Details are copied onto the artist (tags, description, related IDs,
  `website`, `socialLinks`) only for `AUTO_MATCHED` and `VERIFIED`. Today they
  are written for review matches too. With the public gating in section 4, a
  match in review shows nothing publicly.
- Save the matched name (`musicbrainzName`) and the first
  `open.spotify.com/artist/<id>` link (`musicbrainzSpotifyId`).
- Order: artists with an upcoming music show first, then oldest.
- Retry a 503 or 500 up to three times with a growing wait. An artist that
  still fails stays as it was.
- Nightly limit rises from 50 to 150 artists. MusicBrainz has no daily quota;
  each artist is two or three requests at one a second, so about ten minutes,
  still done before the 06:00 sync.

**Re-checking existing MusicBrainz matches.** After pending artists, the job
takes existing `AUTO_MATCHED` and `NEEDS_REVIEW` matches with
`musicbrainzMatchCheckedAt` null, upcoming shows first. For each it fetches
the matched artist by ID (one request; the name is not stored today), scores
the name with the new rules and saves the name and Spotify link.

- Same name → status unchanged, details kept.
- Otherwise an existing automatic match becomes `NEEDS_REVIEW`, and the
  details that match copied are removed: tags, description, related IDs,
  `website` and `socialLinks`. Only the MusicBrainz matcher writes those two
  today (`musicbrainz/artist-matcher.ts`, which replaces `socialLinks`
  whole); the plan must re-confirm that before clearing them.
- Shared names are not re-tested on a re-check (that needs a search); an
  existing same-name match stands.
- `VERIFIED` matches only get their name and Spotify link saved.
- The existing shortcut that treats a pending artist with a stored
  `musicbrainzId` as certain stays, since that ID was set deliberately.

**Cross-check.** When MusicBrainz saves or changes `musicbrainzSpotifyId` for
an artist whose Spotify match is automatic, and the IDs differ, the Spotify
match is queued for one more look by clearing `spotifyMatchCheckedAt`. To stop
this repeating, it is cleared only if the Spotify match was last checked
before the MusicBrainz link was saved. Once the Spotify side has been judged
with that link in view, the disagreement is settled and is not raised again
unless the link changes. Hand-verified Spotify matches are never queued.

The MusicBrainz note is shown on `app/pages/admin/artists.vue`, where that
review lives.

### 6. Re-checking existing matches

No separate script. Each nightly job works in this order, within its existing
limit of 50 artists:

1. new pending artists with an upcoming music show (there are only a few a
   night, and they feed the playlists too);
1a. song re-pick only, for approved artists whose songs were picked by name
   (section 1): those in a playlist first, then others with an upcoming music
   show. Tracked by a boolean column, `spotifyTracksById`, false for every
   artist until their songs are chosen by ID. The weekly refresh takes the
   rest;
2. existing matches never re-checked (`...CheckedAt` null) with an upcoming
   music show: automatic matches first, then hand-verified, then those in
   review;
3. pending artists with only past shows;
4. the remaining un-re-checked matches.

Hand-verified artists are in steps 2 and 4 for a song re-pick only (1 to 3
calls, counted in the budget); their match is not judged again.

A re-check runs the same steps as a new match. Playlists, event cards and
`audio-features.ts` include only `AUTO_MATCHED` and `VERIFIED` artists, so the
status decides whether songs stay public. Outcomes for an existing automatic
match (Andrew's decision, 2026-12-18: keep songs in while only unsure):

| Re-check result | Status | Songs in playlists |
|---|---|---|
| Not doubtful, or AI accepts the same artist | stays `AUTO_MATCHED` | yes, re-picked by ID |
| AI is unsure | stays `AUTO_MATCHED`, flagged | yes, re-picked by ID |
| AI call fails | unchanged, tried again next night | yes, as before |
| AI accepts a different candidate | `NEEDS_REVIEW`, both noted | no |
| AI answers "none" | `NEEDS_REVIEW`, reason noted | no |

"None" on a re-check goes to review rather than straight to No match (my call:
it overturns an earlier decision, so a person should see it once).

The flag is a new boolean column, `spotifyMatchFlagged`. The admin review list
shows `NEEDS_REVIEW` artists and flagged ones, flagged ones marked as still in
playlists. Verifying, re-matching or rejecting in the admin clears the flag.

For an artist already in review, a re-check can accept (it leaves the list),
answer "none" (`NO_MATCH`, as for a new match), or stay in review with the
note added. Hand-verified artists only have their songs re-picked by ID.

The existing `limit` parameter still allows a larger manual batch, within
`maxCalls`. At 200 calls a night, step 1a takes a few nights and the 523 + 55 +
179 upcoming ones a further month or so, since doubtful artists cost more
calls. Manual batches
would shorten that if the quota allows; the real cost per artist will be known
after the dry run.

### 7. What Andrew sees

- Admin Spotify page: under each artist, one line with the source and note,
  and whether MusicBrainz agrees. No layout change.
- Slack summary after each run adds: accepted by AI, rejected by AI, sent to
  review, confirmed by MusicBrainz, re-checked.

## Changes made while building the AI check (2026-12-22)

These replace what the sections above say where they differ.

Release evidence comes from catalogue search under each candidate's own name. The per-artist releases lookup allows only about 100 calls a day and the song picker needs it, so it fills in only candidates search found fewer than three releases for, at most 20 times a run.

A candidate judged without that fill-in is marked as having incomplete evidence. An AI "none" reached on incomplete evidence does not remove anything: an automatic match stays in the playlists and is flagged, an artist in review keeps its candidate, and a new artist goes to review. In each case the artist is left unchecked so that it is judged again later. For a new artist or one in review the rule applies when any candidate weighed was incomplete; for an automatic match, only when the matched artist was. Because new artists and song re-picks use the lookups first, an artist can get the same answer week after week; it stays in the review list with the reason, where a person can settle it.

A failed attempt never becomes a verdict, however many nights it repeats. When the AI answers but not usably (cut off, declined or unreadable after one retry), and in the incomplete-evidence cases above, the attempt only records its date in `spotifyMatchTriedAt`. Both queues take artists never tried first and then the longest since tried, and leave an artist tried in the last seven days alone, so artists that keep failing cost one try a week each. When the AI cannot be reached nothing is written at all, and the artist is first in line the next night.

The run stops matching and re-checking after three failures to reach the AI in a row, or five unusable answers in a row. Any answer, usable or not, shows the AI is reachable and resets the first count; only a usable answer resets the second. Song re-picks continue after a stop.

Known gaps: three artists whose AI call throws every night (not an unusable answer, an error for that input) would sit first in line and stop every run until a person settles them, which Slack reports nightly. The Pending count in the admin includes artists on the seven-day wait.

A re-check keeps an unsure automatic match public only when the stored Spotify artist was among those the AI weighed.

## Testing

Unit tests with mocked HTTP and a mocked AI call, built from the real cases:
Katie Porter (right artist, songs by ID only), Omega (shared name → check),
Bunnies (one word → check), Lori McKenna with a matching MusicBrainz link
(accepted without a check), Rev Tor Band / TOR BAND (not auto-matched),
a 503 retried then succeeding, a rate-limit refusal stopping the batch
mid-check, an unparsable AI answer becoming review, and a re-check that
is unsure leaving the artist in playlists and flagged, a re-check that picks a
different artist moving them to review, MusicBrainz agreement ignored when the
MusicBrainz match has not been re-checked, a demoted MusicBrainz match having
its copied details cleared, an AI outage writing nothing, a cross-check
disagreement raised once and not again, the sync not fetching for an artist
whose song list is empty but dated, and the artist API hiding the Spotify
player and MusicBrainz details for a match in review.

Before merging, a dry run against production data: run the new decision logic
read-only over about 50 existing matches with upcoming shows and report what
would change, so the AI prompt can be tuned on real cases before it writes
anything. The sample is weighted toward one-word and shared names. The report
gives, for the judged ones, how many were accepted, rejected and unsure, the
Spotify calls used per artist, and each decision with its reason for Andrew
to read. If more than about a third come back unsure, the prompt or the
evidence is reworked before merging; the AI check is not switched on with a
result Andrew has not seen.

## Build order

Three pull requests, each useful alone:

1. Songs by ID, the first-pass re-pick, the sync change and the public-page
   gating. No AI. Fixes the wrong songs already in playlists.
2. The Spotify doubtful rules, the AI check, the new columns, the re-check
   queue and the admin notes. Merged only after the dry run.
3. MusicBrainz: shared scoring, ordering, retry, saved link, re-check and
   cross-check.

## Left to the builder

- Exact prompt wording and how much description text to send.
- Function and file layout inside `server/services/artist-match/`.
- Wait times for the MusicBrainz retry.

## My calls, for Andrew to check

1. One-word names always get the AI check.
2. AI answer "none of these" becomes No match, not review.
3. Tribute acts are judged by the AI instead of always going to review.
4. Near-name candidates (0.5 to 0.9) get the AI check only when there is an
   upcoming show.
5. MusicBrainz agreement accepts a match without the AI check, but does not
   mark it as hand-verified.
6. Re-checking rides on the nightly jobs rather than a one-off script.
7. Nightly Spotify budget of 200 calls; MusicBrainz nightly limit raised to
   150 artists.
8. MusicBrainz agreement only counts once the MusicBrainz match has itself
   passed the new rules, and never for one-word names.
9. A demoted MusicBrainz match has its copied details removed, and nothing
   from a match in review is shown publicly on either service.
10. MusicBrainz is rules-only this round; the AI check is Spotify-only.
11. An AI outage writes nothing and the artist is retried the next night.
12. Songs in current playlists are re-picked first, before any re-judging.
13. Three pull requests, in the order above.
