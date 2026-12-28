<template>
  <div class="mx-auto max-w-md py-6 text-ink sm:py-10">
    <h1 class="font-display text-3xl font-bold leading-tight">
      Reset your password
    </h1>
    <p
      v-if="!success"
      class="mt-2 text-mute"
    >
      We'll email you a link to set a new one.
    </p>

    <p
      v-if="error"
      role="alert"
      class="mt-6 rounded-lg border-[1.5px] border-danger px-4 py-3 text-danger"
    >
      {{ error }}
    </p>
    <!-- Always present, so a screen reader announces the message when it arrives -->
    <div role="status">
      <p
        v-if="success"
        class="look-on-soft mt-6 rounded-lg bg-soft px-4 py-3"
      >
        {{ success }}
      </p>
    </div>

    <form
      v-if="!success"
      class="mt-8 space-y-4"
      @submit.prevent="handleSubmit"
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
      <UButton
        type="submit"
        size="lg"
        block
        :loading="loading"
      >
        Email me a link
      </UButton>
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
useSeoMeta({ title: 'Reset your password - AroundHere.live' })

const email = ref('')
const loading = ref(false)
const error = ref('')
const success = ref('')

const handleSubmit = async () => {
  error.value = ''
  success.value = ''
  loading.value = true

  try {
    await $fetch('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: email.value },
    })

    success.value = 'If there\'s an account with that address, we\'ve sent it a link. It lasts an hour. If it doesn\'t arrive in a few minutes, check your spam folder or try again.'
    email.value = ''
  } catch (err: any) {
    error.value = err.data?.message || 'That didn\'t send. Please try again.'
  } finally {
    loading.value = false
  }
}
</script>
