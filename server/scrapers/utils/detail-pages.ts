import { parseUrl } from './links'
import { politeFetchText } from './polite-fetch'

/** The nightly run allows a scraper about five minutes, and one request can take a minute. */
const LONGEST_READ_MS = 4 * 60_000
const MOST_FAILURES_IN_A_ROW = 4

interface DetailPagesOptions {
  fetchPage?: (url: string) => Promise<string>
  clock?: () => number
}

const hostOf = (url: string) => parseUrl(url)?.host.replace(/^www\./, '')

/**
 * A reader for the pages a venue's list links to. It asks only the venue's own
 * site, since the addresses come from the page. Once time is up, or the site
 * refuses or keeps failing, it asks for nothing more and every later call
 * throws. The caller reports those pages as failed, so saved shows stay up.
 */
export function detailPages(site: string, { fetchPage = politeFetchText, clock = Date.now }: DetailPagesOptions = {}): (url: string) => Promise<string> {
  const startedAt = clock()
  let failures = 0
  let stopped: string | undefined

  return async (url) => {
    if (!hostOf(url) || hostOf(url) !== hostOf(site)) throw new Error(`Leads to another site: ${url}`)
    if (!stopped && clock() - startedAt >= LONGEST_READ_MS) stopped = 'No time left to read this page'
    if (stopped) throw new Error(stopped)
    try {
      const html = await fetchPage(url)
      failures = 0
      return html
    } catch (error) {
      const refused = error instanceof Error && /^HTTP (?:403|429)\b/.test(error.message)
      if (refused || ++failures >= MOST_FAILURES_IN_A_ROW) stopped = 'The site stopped answering; not asking again'
      throw error
    }
  }
}
