<script setup lang="ts">
const props = defineProps<{
  eventId: string
  // Named on the sign-in page when a signed-out visitor clicks
  eventName?: string
}>()

const emit = defineEmits<{
  (e: 'update', counts: { interestedCount: number; goingCount: number }): void
}>()

const { loggedIn } = useUserSession()
const { isInterested, isGoing, toggleAttendance } = useEventAttendance()
const toast = useToast()

const { requestSignIn } = useSignInAction()

function promptLogin(kind: 'interested' | 'going') {
  const notice = toast.add({
    title: 'Sign in to save events',
    description: 'Your saved events are kept in your account and come back in the Wednesday email.',
    icon: 'i-heroicons-user-circle',
    color: 'info',
    duration: 8000,
    actions: [{
      label: 'Sign in',
      color: 'primary',
      onClick: () => {
        toast.remove(notice.id)
        requestSignIn({ kind, id: props.eventId, name: props.eventName || 'this event' })
      },
    }],
  })
}

const toggling = ref(false)
// Which button is waiting, so only that one shows it
const busy = ref<'interested' | 'going' | null>(null)

const interested = computed(() => isInterested(props.eventId))
const going = computed(() => isGoing(props.eventId))

async function handleInterested() {
  if (toggling.value) return
  if (!loggedIn.value) {
    promptLogin('interested')
    return
  }

  toggling.value = true
  busy.value = 'interested'

  try {
    const result = await toggleAttendance(props.eventId, 'INTERESTED')
    if (result) {
      emit('update', result)
    }
  } finally {
    toggling.value = false
    busy.value = null
  }
}

async function handleGoing() {
  if (toggling.value) return
  if (!loggedIn.value) {
    promptLogin('going')
    return
  }

  toggling.value = true
  busy.value = 'going'

  try {
    const result = await toggleAttendance(props.eventId, 'GOING')
    if (result) {
      emit('update', result)
    }
  } finally {
    toggling.value = false
    busy.value = null
  }
}
</script>

<template>
  <div class="contents">
    <UButton
      color="neutral"
      :variant="interested ? 'solid' : 'outline'"
      size="lg"
      :aria-pressed="interested"
      :loading="busy === 'interested'"
      :disabled="toggling"
      @click.prevent.stop="handleInterested"
    >
      Interested
    </UButton>
    <UButton
      color="neutral"
      :variant="going ? 'solid' : 'outline'"
      size="lg"
      :aria-pressed="going"
      :loading="busy === 'going'"
      :disabled="toggling"
      @click.prevent.stop="handleGoing"
    >
      Going
    </UButton>
  </div>
</template>
