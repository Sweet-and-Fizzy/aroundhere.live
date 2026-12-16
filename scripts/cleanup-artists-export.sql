-- Read-only export for scripts/cleanup-artists.ts. Run with psql -At.
SELECT json_build_object('type', 'event', 'id', e.id, 'title', e.title, 'description', left(e.description, 1500),
  'venue', v.name, 'isMusic', e."isMusic", 'eventType', e."eventType", 'createdAt', (extract(epoch FROM e."createdAt") * 1000)::bigint,
  'submitted', e."submittedById" IS NOT NULL,
  'links', (SELECT coalesce(json_agg(json_build_object('id', ea.id, 'slug', a.slug, 'name', a.name) ORDER BY ea."order", ea.id), '[]')
            FROM event_artists ea JOIN artists a ON a.id = ea."artistId" WHERE ea."eventId" = e.id))
FROM events e LEFT JOIN venues v ON v.id = e."venueId"
WHERE e."isMusic" IS NOT NULL;

SELECT json_build_object('type', 'artist', 'id', id, 'name', name, 'slug', slug,
  'spotifyName', "spotifyName", 'spotifyMatchStatus', "spotifyMatchStatus",
  'followed', EXISTS (SELECT 1 FROM user_favorite_artists f WHERE f."artistId" = artists.id))
FROM artists;
