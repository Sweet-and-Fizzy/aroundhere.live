<script setup lang="ts">
import { peekPending, signInHeadline, type PendingAction } from '~/lib/signInAction'

const route = useRoute()
const router = useRouter()
const { fetch: refreshSession } = useUserSession()

const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const loading = ref(false)
const error = ref('')

const redirectTo = computed(() => route.query.redirect as string || '/')
const loginLink = computed(() => redirectTo.value !== '/'
  ? `/login?redirect=${encodeURIComponent(redirectTo.value)}`
  : '/login')

// What the visitor clicked before coming here, as on the sign-in page
const waiting = ref<PendingAction | null>(null)
const headline = computed(() => waiting.value
  ? signInHeadline(waiting.value).replace(/^Sign in/, 'Create an account')
  : 'Create an account')

onMounted(() => {
  const pending = peekPending(localStorage)
  waiting.value = pending && pending.path === redirectTo.value.split(/[?#]/)[0] ? pending : null
})

const mismatch = computed(() => !!confirmPassword.value && password.value !== confirmPassword.value)
const isFormValid = computed(() => !!email.value && password.value.length >= 8 && password.value === confirmPassword.value)

async function handleRegister() {
  error.value = ''
  loading.value = true
  try {
    const { needsArea } = await $fetch('/api/auth/register', {
      method: 'POST',
      body: { email: email.value, password: password.value },
    })
    // Back where they were, by way of "Choose your area"
    await refreshSession()
    router.push(afterSignInPath(redirectTo.value, needsArea))
  } catch (err: any) {
    error.value = err.data?.message || 'The account was not created. Try again.'
  } finally {
    loading.value = false
  }
}

useSeoMeta({ title: 'Create an account' })
</script>

<template>
  <div class="mx-auto max-w-md py-6 sm:py-10 text-ink">
    <h1 class="font-display text-3xl font-bold leading-tight">
      {{ headline }}
    </h1>
    <p class="mt-2 text-mute">
      Already have one? <NuxtLink
        :to="loginLink"
        class="look-link"
      >Sign in</NuxtLink>
    </p>

    <p
      v-if="error"
      role="alert"
      class="mt-6 rounded-lg border-[1.5px] border-danger px-4 py-3 text-danger"
    >
      {{ error }}
    </p>

    <div class="mt-8">
      <GoogleSignInButton :redirect="redirectTo" />
    </div>

    <p class="my-6 flex items-center gap-3 text-sm text-mute">
      <span class="h-px flex-1 bg-line" />
      or with your email
      <span class="h-px flex-1 bg-line" />
    </p>

    <form
      class="space-y-4"
      @submit.prevent="handleRegister"
    >
      <div>
        <label
          for="email"
          class="mb-1 block text-sm font-medium"
        >Email address</label>
        <UInput
          id="email"
          v-model="email"
          type="email"
          required
          autocomplete="email"
          size="lg"
          class="w-full"
          :disabled="loading"
        />
      </div>
      <div>
        <label
          for="password"
          class="mb-1 block text-sm font-medium"
        >Password</label>
        <UInput
          id="password"
          v-model="password"
          type="password"
          required
          minlength="8"
          autocomplete="new-password"
          size="lg"
          class="w-full"
          aria-describedby="password-note"
          :disabled="loading"
        />
        <p
          id="password-note"
          class="mt-1 text-sm text-mute"
        >
          At least 8 characters
        </p>
      </div>
      <div>
        <label
          for="confirm-password"
          class="mb-1 block text-sm font-medium"
        >The password again</label>
        <UInput
          id="confirm-password"
          v-model="confirmPassword"
          type="password"
          required
          autocomplete="new-password"
          size="lg"
          class="w-full"
          :aria-invalid="mismatch"
          :aria-describedby="mismatch ? 'confirm-note' : undefined"
          :disabled="loading"
        />
        <p
          v-if="mismatch"
          id="confirm-note"
          class="mt-1 text-sm text-danger"
        >
          The passwords are different
        </p>
      </div>
      <UButton
        type="submit"
        size="lg"
        block
        :loading="loading"
        :disabled="!isFormValid"
      >
        Create account
      </UButton>
    </form>

    <p class="mt-10 text-sm text-mute">
      By creating an account you agree to our <NuxtLink
        to="/privacy"
        class="look-link"
      >privacy policy</NuxtLink>.
    </p>
  </div>
</template>
