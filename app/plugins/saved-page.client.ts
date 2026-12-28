import { defineNuxtPlugin, useRuntimeConfig } from '#imports'
import { replaceSavedPage } from '~/lib/savedPage'

const SIGNS_OF_USE = ['pointerdown', 'keydown', 'input'] as const

/** See replaceSavedPage. Does not hold up the page. */
export default defineNuxtPlugin(() => {
  if (import.meta.dev) return
  const { buildId, baseURL, buildAssetsDir } = useRuntimeConfig().app
  const latest = `${baseURL}/${buildAssetsDir}/builds/latest.json`.replace(/\/{2,}/g, '/')
  const path = window.location.pathname

  let used = false
  const use = () => { used = true }
  for (const sign of SIGNS_OF_USE) window.addEventListener(sign, use, { capture: true, passive: true })

  void replaceSavedPage({
    current: buildId,
    // Past any saved copy, or the old page would be told it is the newest. Given
    // up on quickly: during a release an answer can take half a minute
    latest: () => $fetch<unknown, string>(latest, { query: { at: Date.now() }, cache: 'no-store', timeout: 2500, retry: false }),
    page: path,
    inUse: () => used || window.location.pathname !== path,
    store: () => window.sessionStorage,
    reload: () => window.location.reload(),
  }).finally(() => {
    for (const sign of SIGNS_OF_USE) window.removeEventListener(sign, use, { capture: true })
  })
})
