/**
 * Pages say how they may be kept: only by the person's own browser, since a page
 * can hold their details, and checked with the site before being shown again. A
 * phone reopening an old tab may skip that check; app/lib/savedPage.ts covers it.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:response', (response, { event }) => {
    // The error page is drawn by a request of its own, whose headers replace
    // those of the response that failed, stricter rules included
    if (event.path.startsWith('/__nuxt_error')) return
    response.headers = { 'cache-control': 'private, no-cache', ...response.headers }
  })
})
