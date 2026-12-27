<script setup lang="ts">
// Confirming takes a click, not a page load, because mail scanners open links.
definePageMeta({ title: 'Confirm your address' })
useSeoMeta({ robots: 'noindex' })

const route = useRoute()
const status = ref<'idle' | 'working' | 'done' | 'bad-link'>('idle')
const problem = ref('')
// Asked for only when this browser is not signed in to the account
const needsPassword = ref(false)
const password = ref('')

async function confirm() {
  status.value = 'working'
  problem.value = ''
  try {
    await $fetch('/api/auth/confirm-address', {
      method: 'POST',
      body: { token: route.query.token, password: password.value || undefined },
    })
    status.value = 'done'
  } catch (error: unknown) {
    const code = (error as { statusCode?: number }).statusCode
    status.value = code === 400 ? 'bad-link' : 'idle'
    if (code === 403) {
      if (needsPassword.value) problem.value = 'That password isn\'t right.'
      needsPassword.value = true
    } else if (code !== 400) {
      problem.value = 'Something went wrong. Please try again.'
    }
  }
}
</script>

<template>
  <div class="flex items-center justify-center py-12 px-4">
    <div class="max-w-md w-full text-center">
      <h1 class="text-2xl font-bold text-gray-900 mb-4">
        Confirm your email address
      </h1>

      <div
        role="status"
        class="text-gray-700"
      >
        <p v-if="status === 'done'">
          Your address is confirmed. If you asked for the Wednesday email, it can reach you now.
        </p>
        <p v-else-if="status === 'bad-link'">
          That link didn't work. Links last 24 hours. If your address still needs confirming, setting a new password will confirm it.
        </p>
        <p v-else-if="needsPassword">
          Enter the password you signed up with, so we know it was you.
        </p>
        <p v-else>
          Did you sign up for AroundHere with this address? If it wasn't you, close this page.
        </p>
      </div>

      <NuxtLink
        v-if="status === 'done'"
        to="/"
        class="mt-4 inline-block underline text-gray-700"
      >
        See what's on
      </NuxtLink>
      <NuxtLink
        v-else-if="status === 'bad-link'"
        to="/forgot-password"
        class="mt-4 inline-block underline text-gray-700"
      >
        Set a new password
      </NuxtLink>

      <form
        v-else
        class="mt-6 space-y-4"
        @submit.prevent="confirm"
      >
        <div
          v-if="needsPassword"
          class="text-left"
        >
          <label
            for="confirm-password"
            class="block text-sm font-medium text-gray-900 mb-1"
          >Password</label>
          <UInput
            id="confirm-password"
            v-model="password"
            type="password"
            autocomplete="current-password"
            required
            class="w-full"
          />
        </div>
        <p
          v-if="problem"
          role="alert"
          class="text-red-700"
        >
          {{ problem }}
        </p>
        <UButton
          type="submit"
          :loading="status === 'working'"
        >
          Confirm this address
        </UButton>
        <p
          v-if="needsPassword"
          class="text-sm text-gray-700"
        >
          Never set a password here?
          <NuxtLink
            to="/login"
            class="underline"
          >Sign in with an emailed link</NuxtLink>
          instead. That removes a password someone else may have set.
        </p>
      </form>
    </div>
  </div>
</template>
