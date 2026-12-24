import type { CreateEmailOptions, CreateEmailResponse, ErrorResponse } from 'resend'

type Recipients = CreateEmailOptions['to']

/**
 * Whether a message may really be sent. The dev server (NODE_ENV
 * "development") has a working mail key and a database that can hold real
 * people's addresses, so from there mail goes only to the addresses listed in
 * DEV_EMAIL_TO (comma separated). Everywhere else, production included, mail is
 * sent as normal: if the environment cannot be read, mail still goes out.
 */
export function mayDeliver(to: Recipients, env: Record<string, string | undefined>): boolean {
  if (env.NODE_ENV !== 'development') return true
  const allowed = (env.DEV_EMAIL_TO ?? '').split(',').map(a => a.trim().toLowerCase()).filter(Boolean)
  const recipients = (Array.isArray(to) ? to : [to]).map(a => (/<([^>]+)>/.exec(a)?.[1] ?? a).trim().toLowerCase())
  return recipients.length > 0 && recipients.every(a => allowed.includes(a))
}

/** What the checked sender returns in place of a send the dev server withheld. */
const NOT_SENT_IN_DEV = 'not-sent-in-dev'

/** True when the checked sender held the message back instead of sending it. */
export function wasWithheld(result: { id: string } | null | undefined): boolean {
  return result?.id === NOT_SENT_IN_DEV
}

/**
 * Resend v6 resolves with `{ data, error }` instead of throwing, so a rejected
 * key, unverified domain or exhausted quota looked like a successful send.
 * The checked sender reports the error and throws, so callers' existing
 * catch blocks see the failure. A message the dev server withheld resolves
 * with a result that wasWithheld() recognises: anything that records a send
 * must check it.
 */
export function createCheckedSend(
  send: (options: CreateEmailOptions) => Promise<CreateEmailResponse>,
  report: (kind: string, error: ErrorResponse) => Promise<void>,
) {
  return async function sendEmail(kind: string, options: CreateEmailOptions) {
    if (!mayDeliver(options.to, process.env)) {
      console.warn(`[Email] Not sent from the dev server: ${kind}. Add the address to DEV_EMAIL_TO in .env to receive it.`)
      return { id: NOT_SENT_IN_DEV }
    }
    const { data, error } = await send(options)
    if (error) {
      await report(kind, error)
      throw new Error(`Resend ${error.name}: ${error.message}`)
    }
    return data
  }
}
