<script setup lang="ts">
import { linkAction, linkPrompt, withoutLinkAction, type ActionKind, type LinkPage } from '~/lib/signInAction'

// The line a shared link opens at the top of a venue, artist or event page,
// such as "Add Iron Horse Music Hall to your venues?". The link only asks:
// nothing happens until the visitor clicks. Signed out, the click signs them
// in and brings them back with it done.
const props = defineProps<{
  page: LinkPage
  item: { id: string, name: string, slug?: string }
}>()

const route = useRoute()
const router = useRouter()
const { loggedIn } = useUserSession()
const { loaded, isVenueFavorited, isArtistFavorited } = useFavorites()
const { checkAttendance, getAttendance } = useEventAttendance()
const { requestSignIn, finish } = useSignInAction()

const asked = computed(() => linkAction(route.query, props.page))

const BUTTON: Record<ActionKind, string> = {
  'add-venue': 'Add to my venues',
  'follow-artist': 'Follow',
  'interested': 'Interested',
  'going': 'Going',
  'my-venues': 'See them',
}

// Whether this visitor's saved venues, artists or event marks are known yet;
// until then the question waits rather than flashing for something already done
const attendanceChecked = ref(false)
const ready = computed(() => {
  if (!loggedIn.value) return true
  return props.page === 'event' ? attendanceChecked.value : loaded.value
})

// Already so for this visitor: nothing to ask
const done = computed(() => {
  if (!loggedIn.value) return false
  switch (asked.value) {
    case 'add-venue': return isVenueFavorited(props.item.id)
    case 'follow-artist': return isArtistFavorited(props.item.id)
    case 'interested': return !!getAttendance(props.item.id)
    case 'going': return getAttendance(props.item.id) === 'GOING'
    default: return false
  }
})

const busy = ref(false)

// Answered: off the address, with focus on the page's heading rather than lost
async function clear() {
  await router.replace({ query: withoutLinkAction(route.query), hash: route.hash })
  const heading = document.querySelector<HTMLElement>('main h1')
  if (heading) {
    heading.setAttribute('tabindex', '-1')
    heading.focus()
  }
}

async function confirm() {
  const kind = asked.value
  if (!kind || busy.value) return
  if (!loggedIn.value) {
    await requestSignIn({ kind, ...props.item })
    return
  }
  busy.value = true
  try {
    const result = await finish({ kind, ...props.item, path: route.path })
    if (result !== 'failed') await clear()
  } finally {
    busy.value = false
  }
}

async function checkEvent() {
  if (props.page !== 'event' || !asked.value || !loggedIn.value) return
  await checkAttendance([props.item.id])
  attendanceChecked.value = true
}
onMounted(checkEvent)
watch(loggedIn, checkEvent)
</script>

<template>
  <div
    v-if="asked && ready && !done"
    class="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-soft px-4 py-3 look-on-soft"
    role="region"
    aria-label="A question from the link you followed"
  >
    <p class="font-semibold text-ink">
      {{ linkPrompt(asked, item.name) }}
    </p>
    <div class="flex items-center gap-3">
      <UButton
        :loading="busy"
        @click="confirm"
      >
        {{ BUTTON[asked] }}
      </UButton>
      <button
        type="button"
        class="look-link text-sm"
        @click="clear"
      >
        No thanks
      </button>
    </div>
  </div>
</template>
