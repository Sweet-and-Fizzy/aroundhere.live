const RELOADED_FOR = 'reloaded-for-build:'

interface Check {
  /** The build this page came from. */
  current: string
  /** Asks the site for its newest build. */
  latest: () => Promise<unknown>
  /** The page's address on the site. */
  page: string
  /** Whether someone has started using the page since it loaded. */
  inUse: () => boolean
  /** The browser's storage for this tab. */
  store: () => { getItem: (key: string) => string | null, setItem: (key: string, value: string) => void }
  reload: () => void
}

/**
 * A phone can open a page from its own saved copy without asking the site, and
 * after a release that is the old page with its old styles. Load it again when
 * the site has moved on. Once per page and release, noted first, so it cannot
 * loop, and never under someone's hands.
 */
export async function replaceSavedPage({ current, latest, page, inUse, store, reload }: Check): Promise<void> {
  // Links from our emails can work only once, and loading one again would spend it
  if (page.startsWith('/auth/')) return
  try {
    const id = (await latest() as { id?: unknown } | null)?.id
    if (typeof id !== 'string' || id === current || inUse()) return
    const note = RELOADED_FOR + page
    if (store().getItem(note) === id) return
    store().setItem(note, id)
  } catch {
    return // Offline, too slow, or storage is blocked: the saved page is better than none
  }
  reload()
}
