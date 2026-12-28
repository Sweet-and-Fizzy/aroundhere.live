<template>
  <div class="flex items-center justify-center py-12 px-4">
    <div class="max-w-md w-full text-center">
      <h1 class="font-display text-3xl font-bold leading-tight mb-4">
        {{ heading }}
      </h1>

      <!-- A password set before the address was confirmed -->
      <div v-if="removesPassword">
        <p class="text-mute">
          A password was set for this account before anyone confirmed the email address, so it might not be yours. A calendar app subscribed to your events will need subscribing again too.
        </p>
        <p class="mt-3 text-mute">
          Want to use a password?
          <NuxtLink
            to="/forgot-password"
            class="look-link"
          >Set a new one</NuxtLink>
          instead, which confirms your address as well.
        </p>
        <UButton
          class="mt-6"
          @click="signIn('yes')"
        >
          Sign in and remove the password
        </UButton>
      </div>

      <div
        role="status"
        class="text-mute"
      >
        <p v-if="success">
          Taking you there now.
        </p>
        <p v-else-if="error">
          {{ error }}
        </p>
      </div>
      <UButton
        v-if="error"
        to="/login"
        class="mt-6"
      >
        Get a new link
      </UButton>
    </div>
  </div>
</template>

<script setup lang="ts">
const route = useRoute()
const router = useRouter()
const { fetch: refreshSession } = useUserSession()

const loading = ref(true)
const success = ref(false)
const error = ref('')
// Signing in would remove a password, so it waits for the person to agree
const removesPassword = ref(false)

const heading = computed(() => {
  if (removesPassword.value) return 'Signing in will remove your password'
  if (success.value) return 'You\'re signed in'
  return error.value ? 'That link didn\'t work' : 'Signing you in'
})

async function signIn(removePassword?: 'yes') {
  loading.value = true
  removesPassword.value = false
  try {
    const result = await $fetch('/api/auth/verify', {
      method: 'GET',
      query: { token: route.query.token as string, removePassword },
    })
    if (result.removesPassword) {
      removesPassword.value = true
      return
    }

    // Refresh the client-side session state so admin menu appears
    await refreshSession()

    success.value = true

    // Redirect after 2 seconds (to specified redirect URL or homepage), by way
    // of "Choose your area" if the account has none
    const redirectTo = afterSignInPath(route.query.redirect, result.needsArea)
    setTimeout(() => {
      router.push(redirectTo)
    }, 2000)
  } catch (err: any) {
    error.value = err.statusCode === 401
      ? 'It may have been used already or run out. Links work once, for 15 minutes.'
      : err.data?.message || 'Something went wrong. Please try the link again.'
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (route.query.token) return signIn()
  error.value = 'The link is incomplete. Try copying the whole of it from the email.'
  loading.value = false
})
</script>
