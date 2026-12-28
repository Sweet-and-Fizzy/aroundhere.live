import { inject, provide } from 'vue'
import type { InjectionKey } from 'vue'
import { keepLatest, type Latest } from '~/lib/keepLatest'

export interface AccountPreferences {
  email: string
  displayName: string | null
  regionId: string | null
  region: { id: string; name: string; slug: string } | null
  /** The areas its picks and emails cover now, its own first */
  followedAreas: Array<{ id: string; name: string; slug: string }>
  /** Areas chosen to include besides its own */
  extraAreaIds: string[]
  notifyFavoriteArtists: boolean
  enableRecommendations: boolean
  interestDescription: string | null
  emailVerified: boolean
  /** The Wednesday email can reach this address: confirmed, or sent to before */
  weeklyEmailReaches: boolean
  areaGetsMail: boolean
  availableRegions: Array<{ id: string; name: string; slug: string }>
}

export interface AccountPreferencesStore extends Omit<Latest<AccountPreferences>, 'value'> {
  preferences: Latest<AccountPreferences>['value']
  save: (change: object) => Promise<void>
}

const KEY: InjectionKey<AccountPreferencesStore> = Symbol('account-preferences')

/** The signed-in account's own settings, held by the account area for its pages. */
export function provideAccountPreferences(): AccountPreferencesStore {
  // A plain string: working out this route's type overflows the type checker
  const route: string = '/api/user/preferences'
  const { value, updating, failed, refresh } = keepLatest(() => $fetch<AccountPreferences>(route))

  /**
   * Sends only what is given, then asks again. Asking again drops any answer
   * still on its way from before the save, which would show the old setting.
   */
  async function save(change: object) {
    await $fetch<unknown>(route, { method: 'PUT', body: change as Record<string, unknown> })
    void refresh()
  }

  const store = { preferences: value, updating, failed, refresh, save }
  provide(KEY, store)
  return store
}

export function useAccountPreferences(): AccountPreferencesStore {
  const store = inject(KEY)
  if (!store) throw new Error('useAccountPreferences is only for pages of the account area')
  return store
}
