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
})
