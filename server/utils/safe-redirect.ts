/**
 * Where to send someone after signing in. Only a path on this site is
 * accepted, so a crafted sign-in link cannot send people to another site;
 * anything else falls back to the homepage.
 */
export function safeRedirectPath(value: unknown): string {
  if (typeof value !== 'string') return '/'
  // "//host" and "/\host" are read by browsers as another site
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/'
  // Control characters (tab, newline) are stripped by browsers, which can turn "/\t/host" into "//host"
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/'
  return value
}
