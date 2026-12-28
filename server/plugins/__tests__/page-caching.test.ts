import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

type Response = { headers?: Record<string, string> }
type Plugin = (app: { hooks: { hook: (name: string, run: (response: Response, context: { event: { path: string } }) => void) => void } }) => void
const plugin = (await import('../page-caching')).default as unknown as Plugin

/** What a page is sent with once the plugin has seen it. */
function sent(response: Response, path = '/'): Response {
  plugin({ hooks: { hook: (name, run) => { if (name === 'render:response') run(response, { event: { path } }) } } })
  return response
}

describe('how pages may be kept', () => {
  it('has the browser check for a newer page every time, and nothing in between keep one', () => {
    expect(sent({ headers: { 'content-type': 'text/html' } }).headers)
      .toEqual({ 'content-type': 'text/html', 'cache-control': 'private, no-cache' })
  })

  it('works on a response with no headers yet', () => {
    expect(sent({}).headers).toEqual({ 'cache-control': 'private, no-cache' })
  })

  it('leaves a page that sets its own rule alone', () => {
    expect(sent({ headers: { 'cache-control': 'no-store' } }).headers).toEqual({ 'cache-control': 'no-store' })
  })

  it('leaves the error page alone, so a failed response keeps its own stricter rule', () => {
    expect(sent({ headers: {} }, '/__nuxt_error?statusCode=401').headers).toEqual({})
  })
})
