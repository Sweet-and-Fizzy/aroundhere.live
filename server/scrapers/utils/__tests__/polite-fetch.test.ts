import { ReadableStream } from 'node:stream/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { politeFetchJson } from '../polite-fetch'

afterEach(() => vi.unstubAllGlobals())

describe('reading a site politely', () => {
  it('reads JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"name":"Café"}'))
    expect(await politeFetchJson('https://small.test/a')).toEqual({ name: 'Café' })
  })

  it('stops reading an answer far larger than any calendar', async () => {
    let sent = 0
    // It does end, at 60 MB, so a reader with no limit fails here rather than filling the memory
    const huge = new ReadableStream({
      pull(controller) {
        if (++sent > 60) controller.close()
        else controller.enqueue(new Uint8Array(1_000_000))
      },
    })
    vi.stubGlobal('fetch', async () => new Response(huge as unknown as ConstructorParameters<typeof Response>[0]))
    await expect(politeFetchJson('https://large.test/a')).rejects.toThrow('too large')
    expect(sent).toBeLessThan(50)
  })

  it('follows a move, but not to an address inside our own network', async () => {
    const asked: string[] = []
    const moves: Record<string, string> = { 'https://moved.test/a': 'https://www.moved.test/b', 'https://sly.test/a': 'http://169.254.169.254/latest', 'https://sly.test/b': 'http://some-db:5432/', 'https://loop.test/a': 'https://loop.test/a' }
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url)
      return moves[url] ? new Response(null, { status: 302, headers: { location: moves[url] } }) : new Response('{"ok":true}')
    })
    expect(await politeFetchJson('https://moved.test/a')).toEqual({ ok: true })
    await expect(politeFetchJson('https://sly.test/a')).rejects.toThrow('moved to')
    await expect(politeFetchJson('https://sly.test/b')).rejects.toThrow('moved to')
    await expect(politeFetchJson('https://loop.test/a')).rejects.toThrow('too many times')
    expect(asked.some(url => /169|some-db/.test(url))).toBe(false)
  }, 20_000)
})
