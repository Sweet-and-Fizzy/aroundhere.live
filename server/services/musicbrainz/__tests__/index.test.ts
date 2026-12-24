import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const fetchMock = vi.fn<(url: string, init?: { signal?: AbortSignal }) => Promise<unknown>>()
vi.stubGlobal('fetch', fetchMock)

const { musicBrainzService, MusicBrainzUnavailableError } = await import('../index')

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => '' })
const timedOut = () => Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' })
const failing = (status: number) => ({ ok: false, status, json: async () => ({}), text: async () => 'busy' })
/** Lets the waits between requests pass */
async function settled<T>(work: Promise<T>): Promise<T | Error> {
  const outcome = work.catch((e: Error) => e)
  await vi.advanceTimersByTimeAsync(60_000)
  return outcome
}

describe('the MusicBrainz client', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks for ten candidates', async () => {
    fetchMock.mockResolvedValue(ok({ artists: [] }))
    await settled(musicBrainzService.searchArtist('Omega'))
    expect(new URL(fetchMock.mock.calls[0]![0]).searchParams.get('limit')).toBe('10')
  })

  it('tries again when MusicBrainz is busy, and returns the answer when it comes', async () => {
    fetchMock
      .mockResolvedValueOnce(failing(503))
      .mockResolvedValueOnce(failing(500))
      .mockResolvedValueOnce(ok({ artists: [{ id: 'mb-1', name: 'Omega' }] }))
    const found = await settled(musicBrainzService.searchArtist('Omega'))
    expect(found).toEqual([{ id: 'mb-1', name: 'Omega' }])
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('gives up after three more tries', async () => {
    fetchMock.mockResolvedValue(failing(503))
    expect(await settled(musicBrainzService.searchArtist('Omega'))).toBeInstanceOf(MusicBrainzUnavailableError)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('does not repeat a request MusicBrainz refuses outright', async () => {
    fetchMock.mockResolvedValue(failing(400))
    const error = await settled(musicBrainzService.searchArtist('Omega'))
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(MusicBrainzUnavailableError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('tries again when MusicBrainz says we are asking too fast', async () => {
    fetchMock.mockResolvedValueOnce(failing(429)).mockResolvedValueOnce(ok({ artists: [] }))
    expect(await settled(musicBrainzService.searchArtist('Omega'))).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reports MusicBrainz as out of reach when the connection fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    expect(await settled(musicBrainzService.searchArtist('Omega'))).toBeInstanceOf(MusicBrainzUnavailableError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports MusicBrainz as out of reach when the answer stalls part way', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => { throw timedOut() }, text: async () => '' })
    expect(await settled(musicBrainzService.searchArtist('Omega'))).toBeInstanceOf(MusicBrainzUnavailableError)
  })

  it('reports MusicBrainz as out of reach when the answer is not JSON', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <') }, text: async () => '' })
    expect(await settled(musicBrainzService.searchArtist('Omega'))).toBeInstanceOf(MusicBrainzUnavailableError)
  })

  it('reports MusicBrainz as out of reach when an error answer cannot be read', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({}), text: async () => { throw timedOut() } })
    expect(await settled(musicBrainzService.searchArtist('Omega'))).toBeInstanceOf(MusicBrainzUnavailableError)
  })

  it('reports MusicBrainz as out of reach, without asking again, when it blocks us', async () => {
    fetchMock.mockResolvedValue(failing(403))
    expect(await settled(musicBrainzService.searchArtist('Omega'))).toBeInstanceOf(MusicBrainzUnavailableError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('gives each request fifteen seconds', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    fetchMock.mockResolvedValue(ok({ artists: [] }))
    await settled(musicBrainzService.searchArtist('Omega'))
    expect(timeout).toHaveBeenCalledWith(15_000)
    expect(fetchMock.mock.calls[0]![1]!.signal).toBeInstanceOf(AbortSignal)
  })

  it('never asks more often than once every 1.1 seconds, also after a busy answer', async () => {
    const asked: number[] = []
    fetchMock.mockImplementation(async () => {
      asked.push(Date.now())
      return asked.length === 2 ? failing(503) : ok({ artists: [] })
    })
    await settled(musicBrainzService.searchArtist('One'))
    await settled(musicBrainzService.searchArtist('Two'))
    expect(asked).toHaveLength(3)
    expect(asked[1]! - asked[0]!).toBeGreaterThanOrEqual(1100)
    expect(asked[2]! - asked[1]!).toBeGreaterThanOrEqual(1100)
  })

  const spotify = (id: string, ended = false) => ({ type: 'free streaming', ended, url: { resource: `https://open.spotify.com/artist/${id}` } })
  const entryWith = (...relations: unknown[]) => ok({ id: 'mb-1', name: 'Lori McKenna', relations })

  it('reads the Spotify artist an entry links to', async () => {
    fetchMock.mockResolvedValue(entryWith(
      { type: 'streaming', url: { resource: 'https://open.spotify.com/album/abc' } },
      spotify('1tuJ8qRwBUeC8mZq1TKmmE'),
    ))
    expect(await settled(musicBrainzService.fetchArtistData('mb-1'))).toMatchObject({ spotifyId: '1tuJ8qRwBUeC8mZq1TKmmE' })
  })

  it('ignores a Spotify link MusicBrainz has marked as ended', async () => {
    fetchMock.mockResolvedValue(entryWith(spotify('old', true), spotify('current')))
    expect(await settled(musicBrainzService.fetchArtistData('mb-1'))).toMatchObject({ spotifyId: 'current' })
  })

  it('has no Spotify artist for an entry that links to two', async () => {
    fetchMock.mockResolvedValue(entryWith(spotify('one'), spotify('two')))
    expect(await settled(musicBrainzService.fetchArtistData('mb-1'))).toMatchObject({ spotifyId: null })
  })

  it('has no Spotify artist for an entry without the link', async () => {
    fetchMock.mockResolvedValue(ok({ id: 'mb-1', name: 'Lori McKenna', relations: [] }))
    expect(await settled(musicBrainzService.fetchArtistData('mb-1'))).toMatchObject({ spotifyId: null })
  })
})
