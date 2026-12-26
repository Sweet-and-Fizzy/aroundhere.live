<script setup lang="ts">
import { nextTick } from 'vue'
import { peekPending, signInHeadline, type PendingAction } from '~/lib/signInAction'

const route = useRoute()
const router = useRouter()
const { fetch: refreshSession } = useUserSession()

const email = ref('')
const password = ref('')
const loading = ref(false)
const error = ref('')
const success = ref('')
// A password, or a link sent by email
const method = ref<'password' | 'link'>('password')

const redirectTo = computed(() => route.query.redirect as string || '/')
const registerLink = computed(() => redirectTo.value !== '/'
  ? `/register?redirect=${encodeURIComponent(redirectTo.value)}`
  : '/register')

// What the visitor clicked before coming here, named in the headline. Only
// a record this browser's own button saved for the page they return to.
const waiting = ref<PendingAction | null>(null)
const headline = computed(() => signInHeadline(waiting.value))

onMounted(() => {
  const pending = peekPending(localStorage)
  const returnPath = redirectTo.value.split(/[?#]/)[0]
  waiting.value = pending && pending.path === returnPath ? pending : null

  const urlError = route.query.error as string
  if (urlError === 'auth_failed') {
    error.value = 'Signing in with Google did not work. Try again.'
  } else if (urlError === 'no_email') {
    error.value = 'Google did not share an email address. Try another way to sign in.'
  } else if (urlError === 'account_disabled') {
    error.value = 'This account has been disabled.'
  }
})

async function handlePasswordLogin() {
  error.value = ''
  success.value = ''
  loading.value = true
  try {
    const { needsArea } = await $fetch('/api/auth/login', {
      method: 'POST',
      body: { email: email.value, password: password.value },
    })
    // Back where they were, by way of "Choose your area" if the account has none
    await refreshSession()
    router.push(afterSignInPath(redirectTo.value, needsArea))
  } catch (err: any) {
    error.value = err.data?.message || 'Signing in did not work. Try again.'
  } finally {
    loading.value = false
  }
}

async function handleLink() {
  error.value = ''
  success.value = ''
  loading.value = true
  try {
    await $fetch('/api/auth/send-magic-link', {
      method: 'POST',
      body: { email: email.value, redirect: redirectTo.value !== '/' ? redirectTo.value : undefined },
    })
    success.value = `We sent a sign-in link to ${email.value}. It works once, for the next little while.`
  } catch (err: any) {
    error.value = err.data?.message || 'The link did not send. Try again.'
  } finally {
    loading.value = false
  }
}

// Switching keeps the address typed and puts focus in the new form's field
async function useMethod(next: 'password' | 'link') {
  method.value = next
  error.value = ''
  success.value = ''
  await nextTick()
  document.getElementById(next === 'link' ? 'link-email' : 'email')?.focus()
}

useSeoMeta({ title: 'Sign in' })
</script>

<template>
  <div class="mx-auto max-w-md py-6 sm:py-10 text-ink">
    <h1 class="font-display text-3xl font-bold leading-tight">
      {{ headline }}
    </h1>
    <p class="mt-2 text-mute">
      New here? <NuxtLink
        :to="registerLink"
        class="look-link"
      >Create an account</NuxtLink>
    </p>

    <p
      v-if="error"
      role="alert"
      class="mt-6 rounded-lg border-[1.5px] border-danger px-4 py-3 text-danger"
    >
      {{ error }}
    </p>
    <!-- Always present, so a screen reader announces the message when it arrives -->
    <div
      role="status"
      aria-live="polite"
    >
      <p
        v-if="success"
        class="mt-6 rounded-lg bg-soft px-4 py-3 look-on-soft"
      >
        {{ success }}
      </p>
    </div>

    <div class="mt-8">
      <GoogleSignInButton :redirect="redirectTo" />
    </div>

    <p class="my-6 flex items-center gap-3 text-sm text-mute">
      <span class="h-px flex-1 bg-line" />
      or with your email
      <span class="h-px flex-1 bg-line" />
    </p>

    <form
      v-if="method === 'password'"
      class="space-y-4"
      @submit.prevent="handlePasswordLogin"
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
        <div class="mb-1 flex items-baseline justify-between">
          <label
            for="password"
            class="block text-sm font-medium"
          >Password</label>
          <NuxtLink
            to="/forgot-password"
            class="look-link text-sm"
          >Forgot it?</NuxtLink>
        </div>
        <UInput
          id="password"
          v-model="password"
          type="password"
          required
          autocomplete="current-password"
          size="lg"
          class="w-full"
          :disabled="loading"
        />
      </div>
      <UButton
        type="submit"
        size="lg"
        block
        :loading="loading"
      >
        Sign in
      </UButton>
      <p class="text-center text-sm">
        <button
          type="button"
          class="look-link"
          @click="useMethod('link')"
        >
          Email me a sign-in link instead
        </button>
      </p>
    </form>

    <form
      v-else
      class="space-y-4"
      @submit.prevent="handleLink"
    >
      <div>
        <label
          for="link-email"
          class="mb-1 block text-sm font-medium"
        >Email address</label>
        <UInput
          id="link-email"
          v-model="email"
          type="email"
          required
          autocomplete="email"
          size="lg"
          class="w-full"
          :disabled="loading"
        />
      </div>
      <UButton
        type="submit"
        size="lg"
        block
        :loading="loading"
      >
        Email me a link
      </UButton>
      <p class="text-center text-sm">
        <button
          type="button"
          class="look-link"
          @click="useMethod('password')"
        >
          Use a password instead
        </button>
      </p>
    </form>

    <p class="mt-10 text-sm text-mute">
      By signing in you agree to our <NuxtLink
        to="/privacy"
        class="look-link"
      >privacy policy</NuxtLink>.
    </p>
  </div>
</template>
