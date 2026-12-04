import { describe, expect, it } from 'vitest'
import { safeRedirectPath } from '../safe-redirect'

describe('safeRedirectPath', () => {
  it('keeps a path on this site, with its query string', () => {
    expect(safeRedirectPath('/my-events')).toBe('/my-events')
    expect(safeRedirectPath('/events/some-show?tab=details')).toBe('/events/some-show?tab=details')
  })

  it('falls back to the homepage when nothing usable is given', () => {
    expect(safeRedirectPath(undefined)).toBe('/')
    expect(safeRedirectPath('')).toBe('/')
    expect(safeRedirectPath(['/a', '/b'])).toBe('/')
  })

  it('rejects a value that is not a path, such as an OAuth state token', () => {
    expect(safeRedirectPath('omKTq28ZuGggJFGWTGTIy0_oQ15f2ikmNMk4Sm0gvdc')).toBe('/')
    expect(safeRedirectPath('my-events')).toBe('/')
  })

  it('rejects anything a browser would treat as another site', () => {
    expect(safeRedirectPath('https://evil.example/')).toBe('/')
    expect(safeRedirectPath('//evil.example/')).toBe('/')
    expect(safeRedirectPath('/\\evil.example/')).toBe('/')
    expect(safeRedirectPath('/\t/evil.example/')).toBe('/')
  })
})
