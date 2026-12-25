/**
 * Scraper worker plugin
 * Starts the BullMQ worker when the server starts
 */

import { startScraperWorker, stopScraperWorker } from '../queues/scraper.worker'

export default defineNitroPlugin((nitroApp) => {
  // The browser tests start a copy of the site that must not pick up scraper jobs
  if (process.env.SCRAPER_WORKER === 'off') {
    console.log('[ScraperWorker] Not started (SCRAPER_WORKER=off)')
    return
  }

  // Start worker when server starts
  console.log('[ScraperWorker] Initializing scraper job queue worker...')
  startScraperWorker()

  // Stop worker on shutdown
  nitroApp.hooks.hook('close', async () => {
    console.log('[ScraperWorker] Shutting down worker...')
    await stopScraperWorker()
  })
})
