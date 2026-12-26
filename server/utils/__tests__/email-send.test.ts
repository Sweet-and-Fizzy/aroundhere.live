import { describe, it, expect, vi, afterEach } from 'vitest'
import type { CreateEmailOptions, CreateEmailResponse, ErrorResponse } from 'resend'
import { createCheckedSend, mayDeliver, wasWithheld } from '../email-send'

const options = { from: 'a@example.com', to: 'b@example.com', subject: 's', html: '<p>x</p>' } as CreateEmailOptions

describe('createCheckedSend', () => {
  it('returns the send result when Resend accepts the email', async () => {
    const reported: string[] = []
    const ok: CreateEmailResponse = { data: { id: 'email_1' }, error: null, headers: null }
    const sendEmail = createCheckedSend(async () => ok, async kind => { reported.push(kind) })
    await expect(sendEmail('magic link', options)).resolves.toEqual({ id: 'email_1' })
    expect(reported).toEqual([])
  })

  it('reports and throws when Resend returns an error instead of throwing', async () => {
    const reported: Array<[string, ErrorResponse]> = []
    const error: ErrorResponse = { name: 'validation_error', message: 'The aroundhere.live domain is not verified', statusCode: 403 }
    const failed: CreateEmailResponse = { data: null, error, headers: null }
    const sendEmail = createCheckedSend(async () => failed, async (kind, e) => { reported.push([kind, e]) })
    await expect(sendEmail('magic link', options)).rejects.toThrow('Resend validation_error: The aroundhere.live domain is not verified')
    expect(reported).toEqual([['magic link', error]])
  })
})

describe('mayDeliver', () => {
  it('delivers to anyone when not running the dev server', () => {
    expect(mayDeliver('someone@example.com', { NODE_ENV: 'production' })).toBe(true)
    expect(mayDeliver('someone@example.com', {})).toBe(true)
  })

  it('delivers nothing from the dev server unless the address is allowed', () => {
    expect(mayDeliver('someone@example.com', { NODE_ENV: 'development' })).toBe(false)
    expect(mayDeliver('someone@example.com', { NODE_ENV: 'development', DEV_EMAIL_TO: '' })).toBe(false)
  })

  it('delivers from the dev server to the addresses listed in DEV_EMAIL_TO', () => {
    const env = { NODE_ENV: 'development', DEV_EMAIL_TO: 'Me@Example.com, other@example.com' }
    expect(mayDeliver('me@example.com', env)).toBe(true)
    expect(mayDeliver(['me@example.com', 'OTHER@example.com'], env)).toBe(true)
    expect(mayDeliver(['me@example.com', 'someone@example.com'], env)).toBe(false)
    expect(mayDeliver('Me <me@example.com>', env)).toBe(true)
    expect(mayDeliver([], env)).toBe(false)
  })
})

describe('createCheckedSend on the dev server', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('does not call Resend for an address that is not allowed, and says so', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('DEV_EMAIL_TO', '')
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const send = vi.fn()
    const sendEmail = createCheckedSend(send, async () => {})
    const result = await sendEmail('artist alert', options)
    expect(result).toEqual({ id: 'not-sent-in-dev' })
    expect(wasWithheld(result)).toBe(true)
    expect(send).not.toHaveBeenCalled()
    expect(log.mock.calls[0]![0]).toContain('artist alert')
  })

  it('sends to an allowed address, and does not call that withheld', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('DEV_EMAIL_TO', 'b@example.com')
    const ok: CreateEmailResponse = { data: { id: 'email_2' }, error: null, headers: null }
    const sendEmail = createCheckedSend(async () => ok, async () => {})
    const result = await sendEmail('magic link', options)
    expect(result).toEqual({ id: 'email_2' })
    expect(wasWithheld(result)).toBe(false)
  })
})
