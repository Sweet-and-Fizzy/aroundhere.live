<script setup lang="ts">
// Getting the Wednesday email from the About page. Signed out, an address and
// a button that sends a sign-in link, which makes the account if there is none.
// Signed in, whether the email comes, and what to do if it doesn't. Below
// either, a sample of it for the area the visitor's own email would cover.
import { nextTick } from 'vue'
import { weeklyEmailStatus } from '~/lib/aboutPage'

interface Preferences {
  enableRecommendations: boolean
  areaGetsMail: boolean
  weeklyEmailReaches: boolean
  region: { slug: string; name: string } | null
}

const { loggedIn } = useUserSession()
const { areas, areaSlug, current } = useArea()

const { data: preferences, error, refresh } = useLazyFetch<Preferences>('/api/user/preferences', {
  key: 'about-weekly-email',
  server: false,
  immediate: loggedIn.value,
  watch: [loggedIn],
})
const status = computed(() => preferences.value ? weeklyEmailStatus(preferences.value) : null)

// An account's email covers its own area, whatever this device is showing. Until
// the account is known there is no sample, rather than one for the wrong area.
const sample = computed(() => {
  if (loggedIn.value && !preferences.value && !error.value) return { slug: null, name: null }
  const own = loggedIn.value && preferences.value?.areaGetsMail ? preferences.value.region : null
  return own ?? { slug: areaSlug.value, name: current.value?.name ?? null }
})
const sampleTimezone = computed(() => {
  const area = areas.value.find(a => a.slug === sample.value.slug) as { timezone?: string | null } | undefined
  return area?.timezone ?? null
})

const turningOn = ref(false)
const turnOnFailed = ref(false)
const said = ref<HTMLElement | null>(null)

async function turnOn() {
  if (turningOn.value) return
  turningOn.value = true
  turnOnFailed.value = false
  // A plain string: working out this route's type overflows the type checker
  const route: string = '/api/user/preferences'
  try {
    await $fetch<unknown>(route, { method: 'PUT', body: { enableRecommendations: true } })
    await refresh()
    // The button is gone, so focus goes to what took its place
    await nextTick()
    said.value?.focus()
  } catch {
    turnOnFailed.value = true
  } finally {
    turningOn.value = false
  }
}

const email = ref('')
const sending = ref(false)
const sentTo = ref('')
const failure = ref('')
// Signing in or out while the page is open starts this afresh
watch(loggedIn, () => {
  sentTo.value = ''
  email.value = ''
  failure.value = ''
  turnOnFailed.value = false
})

async function send() {
  if (sending.value) return
  sending.value = true
  // The field can still be edited while this is on its way
  const address = email.value
  failure.value = ''
  try {
    await $fetch('/api/auth/send-magic-link', {
      method: 'POST',
      // Back here signed in, where an account that had turned it off can turn it on
      body: { email: address, redirect: '/how-it-works#about-email' },
    })
    sentTo.value = address
    await nextTick()
    said.value?.focus()
  } catch (err: unknown) {
    failure.value = (err as { statusCode?: number }).statusCode === 429
      ? 'Too many tries for now. Please try again in a little while.'
      : 'That didn\'t send. Check the address and try again.'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div>
    <div v-if="loggedIn">
      <p
        v-if="status"
        ref="said"
        tabindex="-1"
        class="font-semibold"
      >
        <template v-if="status === 'on'">
          You get the Wednesday email. <NuxtLink
            to="/account/email"
            class="look-link"
          >Change your settings</NuxtLink>
        </template>
        <template v-else-if="status === 'needs-area'">
          <NuxtLink
            to="/choose-area"
            class="look-link"
          >Choose your area</NuxtLink> to start getting it.
        </template>
        <template v-else-if="status === 'needs-confirming'">
          <NuxtLink
            to="/account/email"
            class="look-link"
          >Confirm your email address</NuxtLink> to start getting it.
        </template>
        <template v-else>
          You have the Wednesday email turned off.
        </template>
      </p>
      <UButton
        v-if="status === 'off'"
        class="mt-3"
        :aria-disabled="turningOn"
        @click="turnOn"
      >
        {{ turningOn ? 'Turning it on' : 'Turn it on' }}
      </UButton>
      <p
        v-if="turnOnFailed"
        role="alert"
        class="mt-2 text-sm text-danger"
      >
        That didn't save. Please try again.
      </p>
      <p v-if="error && !status">
        <NuxtLink
          to="/account/email"
          class="look-link"
        >
          Your Wednesday email settings
        </NuxtLink>
      </p>
    </div>

    <p
      v-else-if="sentTo"
      ref="said"
      tabindex="-1"
      class="look-on-soft rounded-md bg-soft p-4"
    >
      <span class="font-semibold">Check your inbox.</span> Open the link we sent to {{ sentTo }} to finish. It works for 15 minutes.
    </p>

    <form
      v-else
      @submit.prevent="send"
    >
      <label
        for="weekly-email-address"
        class="mb-1 block text-sm font-medium"
      >Email address</label>
      <div class="flex flex-col gap-2 sm:flex-row">
        <UInput
          id="weekly-email-address"
          v-model="email"
          type="email"
          required
          autocomplete="email"
          size="lg"
          class="w-full sm:max-w-xs"
          aria-describedby="weekly-email-terms"
        />
        <UButton
          type="submit"
          size="lg"
          class="justify-center"
          :aria-disabled="sending"
        >
          {{ sending ? 'Sending' : 'Send me the Wednesday email' }}
        </UButton>
      </div>
      <p
        v-if="failure"
        role="alert"
        class="mt-2 text-sm text-danger"
      >
        {{ failure }}
      </p>
      <p
        id="weekly-email-terms"
        class="mt-2 text-sm text-mute"
      >
        One email a week, and you can stop it any time. This makes you a free account. <NuxtLink
          to="/privacy"
          class="look-link"
        >Privacy</NuxtLink>
      </p>
    </form>

    <AreaEmailSample
      class="mt-6 rounded-md border border-line"
      :area-slug="sample.slug"
      :area-name="sample.name"
      :timezone="sampleTimezone"
    />
  </div>
</template>
