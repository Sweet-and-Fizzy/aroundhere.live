import {
  doneMessage,
  savePending,
  withoutLinkAction,
  type PendingAction,
} from '~/lib/signInAction'
import { DEFAULT_VENUE_FILTERS, type VenueFilters } from '~/lib/venuesPage'

type Outcome =
  | { result: 'done', undo?: () => Promise<void> }
  | { result: 'already' }
  | { result: 'failed' }

const ALREADY: Record<PendingAction['kind'], (name: string) => string> = {
  'add-venue': name => `${name} is already in your venues`,
  'follow-artist': name => `You already follow ${name}`,
  'interested': name => `You already marked ${name}`,
  'going': name => `You are already going to ${name}`,
  'my-venues': () => 'Showing your venues',
}

// Sending a visitor to sign in with what they clicked, and doing it, with a
// confirmation and an undo, once they are back signed in.
export function useSignInAction() {
  const route = useRoute()
  const router = useRouter()
  const toast = useToast()
  const { loaded, fetchFavorites, isArtistFavorited, isVenueFavorited, toggleArtist, toggleVenue } = useFavorites()
  const { checkAttendance, getAttendance, setAttendance, removeAttendance } = useEventAttendance()
  const venueFilters = useState<VenueFilters>('venue-page-filters', () => ({ ...DEFAULT_VENUE_FILTERS }))

  /** Save what was clicked on this page, then go to sign in and come back here */
  function requestSignIn(action: Omit<PendingAction, 'path'>) {
    savePending(localStorage, { ...action, path: route.path })
    const back = router.resolve({ path: route.path, query: withoutLinkAction(route.query), hash: route.hash }).fullPath
    return navigateTo(`/login?redirect=${encodeURIComponent(back)}`)
  }

  const item = (action: PendingAction) => ({ id: action.id, name: action.name, slug: action.slug ?? '' })

  /** Do it, only ever adding, and say how to put back what was there before */
  async function perform(action: PendingAction): Promise<Outcome> {
    switch (action.kind) {
      case 'add-venue':
      case 'follow-artist': {
        if (!loaded.value) await fetchFavorites()
        // Without the account's list, "already saved" can't be told apart
        if (!loaded.value) return { result: 'failed' }
        const venue = action.kind === 'add-venue'
        const has = () => venue ? isVenueFavorited(action.id) : isArtistFavorited(action.id)
        if (has()) return { result: 'already' }
        const toggle = () => venue ? toggleVenue(item(action)) : toggleArtist(item(action))
        if (!(await toggle())) return { result: 'failed' }
        // Undo removes it only if it is still there
        return { result: 'done', undo: async () => { if (has()) await toggle() } }
      }
      case 'interested':
      case 'going': {
        await checkAttendance([action.id])
        const before = getAttendance(action.id)
        // Interested never downgrades Going; Going upgrades Interested
        if (before === 'GOING' || (action.kind === 'interested' && before)) return { result: 'already' }
        const status = action.kind === 'going' ? 'GOING' : 'INTERESTED'
        if (!(await setAttendance(action.id, status))) return { result: 'failed' }
        await refreshNuxtData()
        return {
          result: 'done',
          undo: async () => {
            await (before ? setAttendance(action.id, before) : removeAttendance(action.id))
            await refreshNuxtData()
          },
        }
      }
      case 'my-venues':
        venueFilters.value = { ...venueFilters.value, mineOnly: true }
        return { result: 'done' }
    }
  }

  /** Do it and say what happened, offering to undo */
  async function finish(action: PendingAction): Promise<Outcome['result']> {
    const outcome = await perform(action)
    if (outcome.result === 'failed') {
      toast.add({ title: 'That did not go through', description: 'Try the button again.', color: 'error' })
      return outcome.result
    }
    if (outcome.result === 'already') {
      toast.add({ title: ALREADY[action.kind](action.name), color: 'neutral' })
      return outcome.result
    }
    if (action.kind === 'my-venues') return outcome.result
    const undo = outcome.undo
    toast.add({
      title: doneMessage(action),
      color: 'success',
      duration: 15000,
      actions: undo ? [{ label: 'Undo', color: 'neutral', variant: 'outline', onClick: () => { undo() } }] : [],
    })
    return outcome.result
  }

  return { requestSignIn, perform, finish }
}
