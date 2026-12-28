<template>
  <div class="mx-auto max-w-md py-6 text-ink sm:py-10">
    <h1 class="font-display text-3xl font-bold leading-tight">
      Set a new password
    </h1>

    <p
      v-if="error"
      role="alert"
      class="mt-6 rounded-lg border-[1.5px] border-danger px-4 py-3 text-danger"
    >
      {{ error }}
    </p>

    <div
      v-if="!token"
      class="mt-4"
    >
      <p>This link is missing a part, so it can't be used. Copy the whole link from the email, or ask for a new one.</p>
      <UButton
        to="/forgot-password"
        class="mt-6"
      >
        Get a new link
      </UButton>
    </div>

    <form
      v-else
      class="mt-8 space-y-4"
      @submit.prevent="handleSubmit"
    >
      <div>
        <label
          for="password"
          class="mb-1 block text-sm font-medium"
        >New password</label>
        <UInput
          id="password"
          v-model="password"
          type="password"
          required
          autocomplete="new-password"
          size="lg"
          class="w-full"
          aria-describedby="password-help"
          :disabled="loading"
        />
        <p
          id="password-help"
          class="mt-1 text-sm text-mute"
        >
          At least 8 characters.
        </p>
      </div>
      <div>
        <label
          for="confirm-password"
          class="mb-1 block text-sm font-medium"
        >The same password again</label>
        <UInput
          id="confirm-password"
          v-model="confirmPassword"
          type="password"
          required
          autocomplete="new-password"
          size="lg"
          class="w-full"
          aria-describedby="confirm-password-help"
          :disabled="loading"
        />
        <p
          id="confirm-password-help"
          class="mt-1 text-sm text-mute"
        >
          {{ confirmPassword && password !== confirmPassword ? 'These two don\'t match yet.' : '' }}
        </p>
      </div>
      <UButton
        type="submit"
        size="lg"
        block
        :loading="loading"
        :disabled="!isFormValid"
      >
        Save and sign in
      </UButton>
      <p
        v-if="error"
        class="text-center text-sm"
      >
        <NuxtLink
          to="/forgot-password"
          class="look-link"
        >Get a new link</NuxtLink>
      </p>
    </form>

    <p class="mt-6 text-center text-sm">
      <NuxtLink
        to="/login"
        class="look-link"
      >Back to sign in</NuxtLink>
    </p>
  </div>
</template>

<script setup lang="ts">
useSeoMeta({ title: 'Set a new password - AroundHere.live' })

const route = useRoute()
const router = useRouter()
const { fetch: refreshSession } = useUserSession()

const token = computed(() => route.query.token as string)
const password = ref('')
const confirmPassword = ref('')
const loading = ref(false)
const error = ref('')

const isFormValid = computed(() => {
  return password.value.length >= 8 &&
    password.value === confirmPassword.value
})

const handleSubmit = async () => {
  error.value = ''
  loading.value = true

  try {
    const { needsArea } = await $fetch('/api/auth/reset-password', {
      method: 'POST',
      body: {
        token: token.value,
        password: password.value,
      },
    })

    // Refresh session and redirect (user is auto-logged in), by way of
    // "Choose your area" if the account has none
    await refreshSession()
    router.push(afterSignInPath('/', needsArea))
  } catch (err: any) {
    error.value = err.data?.message || 'That didn\'t save. Please try again.'
  } finally {
    loading.value = false
  }
}
</script>
