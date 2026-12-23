/**
 * Trigger artist matching job
 * POST /api/spotify/artists/match
 *
 * Body: { limit?: number, notify?: boolean }
 */

import { matchPendingArtists, getMatchingStats } from '../../../services/spotify/artist-matcher'
import { notifyArtistMatchingResults } from '../../../services/notifications'

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const limit = body?.limit || 50
  const notify = body?.notify !== false // Default to true

  const result = await matchPendingArtists(limit)
  const stats = await getMatchingStats()

  // Send Slack notification if enabled and there are results worth notifying
  // The job also re-picks songs and re-checks existing matches, so those count as results too
  if (notify && (result.processed > 0 || result.rechecked > 0 || result.songsRepicked > 0 || result.errors > 0)) {
    const baseUrl = process.env.NUXT_PUBLIC_SITE_URL || 'https://aroundhere.live'
    await notifyArtistMatchingResults({
      ...result,
      adminUrl: `${baseUrl}/admin/spotify`,
    })
  }

  return {
    job: result,
    stats,
  }
})
