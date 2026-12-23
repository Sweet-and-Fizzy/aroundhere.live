import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { requiresAdmin } from '../admin-routes'

/**
 * Every public route that reads events, venues, artists, regions or playlists
 * must take its conditions from region-visibility, or be listed here with the
 * reason it does not need to. A new public route fails this test until someone
 * has decided which it is.
 */
const ROOT = process.cwd()
const READS = /prisma\.(event|venue|artist|region|spotifyPlaylist)\.(find\w*|count|groupBy|aggregate)\(|\bFROM (events|venues|artists|regions)\b/

const EXEMPT: Record<string, string> = {
  'server/api/events/[id]/submission.get.ts': 'only the person who submitted the event',
  'server/api/events/[id]/submission.patch.ts': 'only the person who submitted the event',
  'server/api/user/submissions.get.ts': 'the person\'s own submissions',
  'server/api/user/moderated-venues.get.ts': 'venues the person moderates',
  'server/api/venues/[id]/submissions/index.get.ts': 'that venue\'s moderators only',
  'server/api/venues/[id]/submissions/[eventId].patch.ts': 'that venue\'s moderators only',
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path)
    return path.endsWith('.ts') ? [path] : []
  })
}

/** /api/events/[id].get.ts -> GET /api/events/x */
function request(file: string): { method: string; path: string } {
  const [, route, method] = file.match(/^server(\/api\/.*?)(?:\/index)?\.(get|post|put|patch|delete)\.ts$/) ?? []
  return { method: (method ?? 'get').toUpperCase(), path: (route ?? '').replace(/\[[^\]]+\]/g, 'x') }
}

const publicReaders = [...files(join(ROOT, 'server/api')), ...files(join(ROOT, 'server/mcp'))]
  .map(path => relative(ROOT, path))
  .filter(file => !/^server\/api\/(cron|debug)\//.test(file))
  .filter((file) => {
    if (!file.startsWith('server/api/')) return true
    const { method, path } = request(file)
    return !requiresAdmin(method, path)
  })
  .filter(file => READS.test(readFileSync(join(ROOT, file), 'utf8')))

describe('public routes and hidden regions', () => {
  it('finds the public routes that read listings', () => {
    expect(publicReaders.length).toBeGreaterThan(20)
    expect(publicReaders).toContain('server/api/events/index.get.ts')
    expect(publicReaders).not.toContain('server/api/admin/regions/index.get.ts')
  })

  it.each(publicReaders.filter(file => !(file in EXEMPT)))('%s applies the hidden-region rule', (file) => {
    expect(readFileSync(join(ROOT, file), 'utf8')).toMatch(/from '[./]+\/utils\/region-visibility'|from '[./]+\/utils\/event-query'/)
  })

  it('has no stale exemptions', () => {
    for (const file of Object.keys(EXEMPT)) expect(publicReaders).toContain(file)
  })
})
