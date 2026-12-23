import { describe, it, expect } from 'vitest'
import { requiresAdmin } from '../admin-routes'

describe('which API requests need an admin or moderator', () => {
  it.each([
    ['GET', '/api/admin/artists'],
    ['POST', '/api/agent/approve'],
  ])('still guards %s %s', (method, path) => {
    expect(requiresAdmin(method, path)).toBe(true)
  })

  it.each([
    ['POST', '/api/spotify/playlists'],
    ['PATCH', '/api/spotify/playlists/abc123'],
    ['DELETE', '/api/spotify/playlists/abc123'],
    ['POST', '/api/spotify/playlists/sync'],
    ['POST', '/api/spotify/artists/match'],
    ['POST', '/api/spotify/artists/backfill-names'],
    ['PATCH', '/api/spotify/artists/abc123'],
    ['GET', '/api/spotify/artists'],
    ['GET', '/api/spotify/artists/stats'],
    ['GET', '/api/spotify/search?q=band'],
    ['GET', '/api/spotify/status'],
    ['GET', '/api/spotify/authorize'],
    ['GET', '/api/spotify/callback?code=x'],
    ['GET', '/api/musicbrainz/search?q=band'],
    ['PATCH', '/api/musicbrainz/artists/abc123'],
    ['PUT', '/api/scrapers/abc123/config'],
    ['GET', '/api/jobs/abc123'],
    ['GET', '/api/scrapers/list'],
    ['POST', '/api/scrapers/abc123/versions'],
    ['GET', '/api/venues/abc123/scraper'],
    ['PATCH', '/api/artists/abc123'],
    ['POST', '/api/events/abc123/artists'],
    ['PATCH', '/api/events/abc123/artists/def456'],
    ['DELETE', '/api/events/abc123/artists/def456'],
  ])('guards %s %s', (method, path) => {
    expect(requiresAdmin(method, path)).toBe(true)
  })

  it.each([
    ['GET', '/api/spotify/playlists'],
    ['GET', '/api/spotify/playlists?x=1'],
    ['GET', '/api/events'],
    ['GET', '/api/events/abc123'],
    ['GET', '/api/events/abc123/artists'],
    ['POST', '/api/events/abc123/attendance'],
    ['POST', '/api/events/abc123/report'],
    ['POST', '/api/events/submit'],
    ['GET', '/api/artists/search?q=band'],
    ['GET', '/api/artists/by-slug/some-band'],
    ['GET', '/api/artists/similar'],
    ['GET', '/api/venues'],
    ['GET', '/api/venues/some-venue'],
    ['POST', '/api/venues/abc123/claim'],
    ['GET', '/api/venues/abc123/submissions'],
    ['POST', '/api/auth/login'],
    ['POST', '/api/cron/spotify'],
    ['POST', '/api/chat'],
  ])('leaves %s %s open to its own checks', (method, path) => {
    expect(requiresAdmin(method, path)).toBe(false)
  })

  it('is not fooled by letter case in the method', () => {
    expect(requiresAdmin('get', '/api/spotify/playlists')).toBe(false)
    expect(requiresAdmin('post', '/api/spotify/playlists')).toBe(true)
  })

  it('does not treat a look-alike path as the public playlist list', () => {
    expect(requiresAdmin('GET', '/api/spotify/playlists/sync')).toBe(true)
    expect(requiresAdmin('GET', '/api/spotify/playlistsX')).toBe(true)
  })

  it('guards a trailing slash the same way', () => {
    expect(requiresAdmin('POST', '/api/spotify/playlists/')).toBe(true)
    expect(requiresAdmin('PATCH', '/api/artists/abc123/')).toBe(true)
  })

  it.each([
    ['POST', '/api/events//artists'],
    ['DELETE', '/api/events//artists/def456'],
    ['PATCH', '/api/events/abc123/artists/'],
    ['PATCH', '/api/artists//'],
    ['GET', '/api/venues//scraper'],
  ])('guards %s %s, where a part of the path is empty', (method, path) => {
    expect(requiresAdmin(method, path)).toBe(true)
  })

  it('does not guard a path that merely starts with a guarded word', () => {
    expect(requiresAdmin('GET', '/api/scrapers-status')).toBe(false)
  })
})
