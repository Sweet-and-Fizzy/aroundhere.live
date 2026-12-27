/**
 * Cron endpoint for Spotify tasks
 * POST /api/cron/spotify
 *
 * Authentication: Requires CRON_SECRET token via query param or header
 *
 * Query params:
 *   task: 'match' | 'sync' | 'photos' | 'refresh' | 'all'
 *   limit: artists to match, default 50, up to 500 (raise it to work through a backlog)
 *   maxCalls: Spotify requests the match task may make, default 200, up to 2000
 *   photoCalls: Spotify requests the photos task may make, default 100, up to 1000
 *
 * Recommended crontab (run after daily scraper run):
 *   Match new artists daily at 5am: 0 5 * * * curl -sX POST "http://localhost:3000/api/cron/spotify?task=match&token=$CRON_SECRET"
 *   Artist photos daily at 5:45am:  45 5 * * * curl -sX POST "http://localhost:3000/api/cron/spotify?task=photos&token=$CRON_SECRET"
 *   Sync playlists daily at 6am:    0 6 * * * curl -sX POST "http://localhost:3000/api/cron/spotify?task=sync&token=$CRON_SECRET"
 *   Refresh tracks weekly Sunday:   0 3 * * 0 curl -sX POST "http://localhost:3000/api/cron/spotify?task=refresh&token=$CRON_SECRET"
 */

import { getQuery } from 'h3'
import { verifyCronAuth } from '../../utils/cron-auth'
import { matchPendingArtists, getMatchingStats, refreshPopularTracks, NIGHTLY_CALL_BUDGET } from '../../services/spotify/artist-matcher'
import { syncAllPlaylists } from '../../services/spotify/playlist-sync'
import { refreshArtistPhotos, photoStepFailed, PHOTO_CALL_BUDGET } from '../../services/spotify/artist-photos-step'
import { notifyArtistMatchingResults } from '../../services/notifications'

interface TaskResult {
  task: string
  success: boolean
  duration: number
  result?: unknown
  error?: string
}

export default defineEventHandler(async (event) => {
  // Verify cron authentication
  verifyCronAuth(event)

  const query = getQuery(event)
  const task = query.task as string || 'all'
  const limit = Math.min(500, Math.max(1, Number(query.limit) || 50))
  const maxCalls = Math.min(2000, Math.max(1, Number(query.maxCalls) || NIGHTLY_CALL_BUDGET))
  const photoCalls = Math.min(1000, Math.max(1, Number(query.photoCalls) || PHOTO_CALL_BUDGET))

  const results: TaskResult[] = []

  // Match artists
  if (task === 'match' || task === 'all') {
    const start = Date.now()
    try {
      console.log('[Cron] Starting artist matching...')
      const result = await matchPendingArtists(limit, maxCalls)
      const stats = await getMatchingStats()

      // Also when nothing got done, so a run stopped by errors or the quota is not silent
      if (result.processed > 0 || result.songsRepicked > 0 || result.songsWaiting > 0 || result.rechecked > 0 || result.errors > 0 || result.rateLimited) {
        const baseUrl = process.env.NUXT_PUBLIC_SITE_URL || 'https://aroundhere.live'
        await notifyArtistMatchingResults({
          ...result,
          adminUrl: `${baseUrl}/admin/spotify`,
        })
      }

      results.push({
        task: 'match',
        success: true,
        duration: Date.now() - start,
        result: { job: result, stats },
      })
    } catch (error) {
      results.push({
        task: 'match',
        success: false,
        duration: Date.now() - start,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    }
  }

  // Sync playlists
  if (task === 'sync' || task === 'all') {
    const start = Date.now()
    try {
      console.log('[Cron] Starting playlist sync...')
      const syncResults = await syncAllPlaylists()

      results.push({
        task: 'sync',
        success: true,
        duration: Date.now() - start,
        result: {
          playlists: syncResults.length,
          tracksAdded: syncResults.reduce((sum, r) => sum + r.tracksAdded, 0),
          tracksRemoved: syncResults.reduce((sum, r) => sum + r.tracksRemoved, 0),
        },
      })
    } catch (error) {
      results.push({
        task: 'sync',
        success: false,
        duration: Date.now() - start,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    }
  }

  // Artists' photos. A rate limit stops the step for the night without failing the run.
  if (task === 'photos' || task === 'all') {
    const start = Date.now()
    try {
      console.log('[Cron] Starting artist photos...')
      const result = await refreshArtistPhotos({ maxCalls: photoCalls })
      const failed = photoStepFailed(result)
      results.push({
        task: 'photos',
        success: !failed,
        duration: Date.now() - start,
        result,
        ...(failed && { error: `every lookup failed (${result.errors} artists); see the app log` }),
      })
    } catch (error) {
      results.push({
        task: 'photos',
        success: false,
        duration: Date.now() - start,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    }
  }

  // Refresh tracks
  if (task === 'refresh') {
    const start = Date.now()
    try {
      console.log('[Cron] Starting track refresh...')
      const result = await refreshPopularTracks(30, 100)

      results.push({
        task: 'refresh',
        success: true,
        duration: Date.now() - start,
        result,
      })
    } catch (error) {
      results.push({
        task: 'refresh',
        success: false,
        duration: Date.now() - start,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    }
  }

  // Tasks catch their own errors; fail the request so server/plugins/cron-monitor.ts records and alerts
  const failed = results.filter(r => !r.success)
  if (failed.length > 0) {
    throw createError({ statusCode: 500, message: failed.map(r => `${r.task}: ${r.error}`).join('; ') })
  }

  return {
    timestamp: new Date().toISOString(),
    results,
  }
})
