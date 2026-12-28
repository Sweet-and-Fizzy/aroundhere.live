<script setup lang="ts">
import { clearPending, settlePending } from '~/lib/signInAction'

// On every page: at the first page after signing in, does what the visitor
// clicked there before signing in, or drops it if they ended up elsewhere.
// Signing out drops it too, so nothing passes to the next person on this
// browser.
const route = useRoute()
const { loggedIn } = useUserSession()
const { finish } = useSignInAction()

function settle() {
  if (!loggedIn.value) return
  const action = settlePending(localStorage, route.path)
  if (action) finish(action)
}

onMounted(settle)
watch(() => route.path, settle)
watch(loggedIn, (now, before) => {
  if (now) settle()
  else if (before) clearPending(localStorage)
})
</script>

<template>
  <span hidden />
</template>
