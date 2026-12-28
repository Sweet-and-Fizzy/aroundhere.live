/**
 * Plain HTTP fetches for the shared platform adapters, made politely: an honest
 * User-Agent that names the site, one request at a time per host, and a short
 * pause between requests to the same host. Some WordPress hosts refuse generic
 * client strings, so the bot names itself rather than posing as a browser.
 */

import { TextDecoder } from 'node:util'

export const BOT_USER_AGENT = 'AroundHereBot/1.0 (+https://aroundhere.live; whatsup@aroundhere.live)'

const PAUSE_MS = 1500
// Long enough for the 9 MB AEG feed, short enough that one stalled site does not hold up the run
const TIMEOUT_MS = 60_000

// The tail of each host's queue, so a new request waits for the one before it
const hostQueues = new Map<string, Promise<unknown>>()
const lastRequestAt = new Map<string, number>()

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const MOST_MOVES = 5
// A name with a dot that is not a number, so never this server or its neighbors
const isPublicSite = ({ protocol, hostname }: URL) => /^https?:$/.test(protocol) && /^(?=.*\.[a-z][a-z\d-]*$)[a-z\d.-]+$/i.test(hostname) && !/\.(?:local|localhost|internal)$/i.test(hostname)

/** Fetch, following moves only to sites on the open web. */
async function fetchPublic(url: string, headers: Record<string, string>): Promise<Response> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let address = url
  for (let moves = 0; moves <= MOST_MOVES; moves++) {
    const response = await fetch(address, { headers, signal, redirect: 'manual' })
    const location = [301, 302, 303, 307, 308].includes(response.status) && response.headers.get('location')
    if (!location) return response
    await response.body?.cancel()
    const next = new URL(location, address)
    if (!isPublicSite(next)) throw new Error(`${url} moved to an address that is not a public site`)
    address = next.href
  }
  throw new Error(`${url} moved too many times`)
}

export async function politeFetch(url: string, accept = 'application/json'): Promise<Response> {
  const host = new URL(url).host
  const previous = hostQueues.get(host) ?? Promise.resolve()

  const request = previous
    .catch(() => undefined)
    .then(async () => {
      const wait = (lastRequestAt.get(host) ?? 0) + PAUSE_MS - Date.now()
      if (wait > 0) await sleep(wait)
      try {
        return await fetchPublic(url, { 'User-Agent': BOT_USER_AGENT, 'Accept': accept })
      } finally {
        lastRequestAt.set(host, Date.now())
      }
    })

  hostQueues.set(host, request)
  return request
}

// The AEG feed is 9 MB; nothing honest is near this
const LARGEST_BYTES = 40_000_000

async function readText(response: Response, url: string): Promise<string> {
  if (!response.body) return ''
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  // Leaving the loop early also closes the connection
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > LARGEST_BYTES) throw new Error(`Response from ${url} is too large`)
    text += decoder.decode(chunk, { stream: true })
  }
  return text + decoder.decode()
}

/** Fetch a page's text, throwing on an HTTP error. */
export async function politeFetchText(url: string, accept = 'text/html'): Promise<string> {
  const response = await politeFetch(url, accept)
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText} from ${url}`)
  return readText(response, url)
}

/** Fetch and parse JSON, throwing on an HTTP error or a body that is not JSON. */
export async function politeFetchJson(url: string): Promise<unknown> {
  const text = await politeFetchText(url, 'application/json')
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`Response from ${url} is not JSON`)
  }
}
