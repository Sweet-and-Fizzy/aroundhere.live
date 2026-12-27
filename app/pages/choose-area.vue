<script setup lang="ts">
definePageMeta({
  middleware: ['auth'],
})

import type { AreaPreselection, StepArea } from '~~/shared/utils/chooseArea'

// How long to wait for the area this device was showing before going without
const PAGE_AREA_WAIT_MS = 1500

const route = useRoute()
const { markChosen } = useAccountArea()
const { regionSlug: siteAreaSlug, loaded: pageAreaLoaded } = useCurrentRegion()
const { followAccountArea } = useArea()

const areas = ref<StepArea[]>([])
const selected = ref<string | undefined>()
// A long list of areas opens folded
const showAllAreas = ref(false)
// The area the step opened on, which stays first in the list whatever is picked
const preselection = ref<AreaPreselection | null>(null)
// The account's weekly email setting, as it was and as the box now shows it
const weeklyEmailAtLoad = ref(false)
const weeklyEmail = ref(false)
// The weekly email only goes to a confirmed address
const emailVerified = ref(true)
// Signing up with a password sends the link without being asked
const confirmLinkSent = ref(false)
const confirmLink = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle')
const loading = ref(true)
const saving = ref(false)
const error = ref('')

// Where the person was heading before this step; only ever a path on this
// site, and never this step again
const destination = computed(() => afterAreaChosenPath(route.query.redirect))

const selectedArea = computed(() => areas.value.find(area => area.id === selected.value) ?? null)

const items = computed(() => areaStepItems(areas.value, preselection.value))
const visible = computed(() => areaStepSplit(items.value, showAllAreas.value))

// What the site has as the current area, once it has worked that out
function siteArea(): Promise<string | null> {
  if (pageAreaLoaded.value) return Promise.resolve(siteAreaSlug.value)
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      stop()
      resolve(siteAreaSlug.value)
    }
    const timer = setTimeout(done, PAGE_AREA_WAIT_MS)
    const stop = watch(pageAreaLoaded, (loaded) => {
      if (loaded) done()
    })
  })
}

// The area this device was showing, and whether it ever really looked at one
async function pageArea() {
  const read = (key: string) => {
    try {
      return localStorage.getItem(key)
    } catch {
      // Storage can be unavailable (private mode, blocked site data)
      return null
    }
  }
  return deviceArea({ mapBounds: read('mapBounds'), filters: read('eventFilters'), siteSlug: await siteArea() })
}

onMounted(async () => {
  try {
    // Public areas only, whoever is asking
    const choices = await $fetch('/api/user/area-choices')
    areas.value = choices.areas
    emailVerified.value = choices.emailVerified
    confirmLinkSent.value = choices.confirmLinkSent
    weeklyEmailAtLoad.value = choices.weeklyEmail
    weeklyEmail.value = choices.weeklyEmail

    // Shown ready-picked, but nothing is saved until the button is pressed
    preselection.value = areaPreselection({
      areas: choices.areas,
      currentId: choices.currentId,
      suggestedId: choices.suggestedId,
      pageArea: choices.currentId || choices.suggestedId ? null : await pageArea(),
    })
    selected.value = preselection.value?.id
  } catch {
    error.value = 'The list of areas could not be loaded. Please try again.'
  } finally {
    loading.value = false
  }
})

async function save() {
  if (!selected.value) return
  error.value = ''
  saving.value = true
  try {
    await $fetch('/api/user/preferences', {
      method: 'PUT',
      body: areaStepSave({
        areaId: selected.value,
        weeklyEmail: weeklyEmail.value,
        weeklyEmailAtLoad: weeklyEmailAtLoad.value,
      }),
    })
    markChosen()
    // The area just chosen is the one this device opens on from now
    if (selectedArea.value) followAccountArea(selectedArea.value.slug)
    await navigateTo(destination.value)
  } catch {
    error.value = 'Your area could not be saved. Please try again.'
  } finally {
    saving.value = false
  }
}

async function sendConfirmLink() {
  confirmLink.value = 'sending'
  try {
    // Goes to the account's own address; nothing is sent from here
    const { sent } = await $fetch('/api/user/confirm-email-link', { method: 'POST' })
    if (sent) {
      confirmLink.value = 'sent'
    } else {
      // Nothing was sent because the address is already confirmed
      emailVerified.value = true
      confirmLink.value = 'idle'
    }
  } catch {
    confirmLink.value = 'failed'
  }
}

useSeoMeta({
  title: 'Choose your area',
  robots: 'noindex',
})
</script>

<template>
  <div class="mx-auto max-w-xl px-4 py-8 sm:py-12">
    <div
      v-if="loading"
      class="flex justify-center py-8"
    >
      <UIcon
        name="i-heroicons-arrow-path"
        class="w-6 h-6 animate-spin text-gray-400"
      />
    </div>

    <form
      class="space-y-5"
      :class="{ hidden: loading }"
      @submit.prevent="save"
    >
      <section class="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div class="px-4 pt-5 pb-4">
          <h1
            id="choose-area-heading"
            class="text-2xl font-bold text-gray-900"
          >
            Choose your area
          </h1>
          <p
            id="choose-area-intro"
            class="mt-1.5 text-[15px] leading-snug text-gray-600"
          >
            This is the area you'll see first. You can still look at events in any area, and change this in settings.
          </p>
        </div>

        <div
          v-if="error"
          class="border-t border-gray-200 bg-red-50 px-4 py-3"
          role="alert"
        >
          <p class="text-sm font-medium text-red-800">
            {{ error }}
          </p>
        </div>

        <div
          role="radiogroup"
          aria-labelledby="choose-area-heading"
          aria-describedby="choose-area-intro"
          class="divide-y divide-gray-200 border-t border-gray-200"
        >
          <label
            v-for="item in visible.shown"
            :key="item.value"
            class="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2.5 has-[:checked]:bg-primary-50"
          >
            <input
              v-model="selected"
              type="radio"
              name="area"
              :value="item.value"
              class="h-[18px] w-[18px] shrink-0 accent-primary-600"
            >
            <span class="flex-1 text-base text-gray-900">{{ item.label }}</span>
            <span
              v-if="item.description"
              class="text-right text-sm text-gray-500"
            >{{ item.description }}</span>
          </label>
          <button
            v-if="visible.more > 0"
            type="button"
            class="block min-h-11 w-full px-4 py-2.5 text-left text-[15px] font-medium text-primary-700 hover:underline"
            @click="showAllAreas = true"
          >
            Show {{ visible.more }} more areas
          </button>
        </div>
      </section>

      <section
        class="overflow-hidden rounded-lg border border-gray-200 bg-white"
        aria-labelledby="choose-area-email-heading"
      >
        <div class="px-4 pt-5 pb-4">
          <h2
            id="choose-area-email-heading"
            class="text-xl font-bold text-gray-900"
          >
            The Wednesday email
          </h2>
          <UCheckbox
            v-model="weeklyEmail"
            class="mt-3"
            label="Email me what's happening around here each Wednesday"
            aria-describedby="choose-area-small-print"
          />
          <div
            v-if="weeklyEmail && !emailVerified"
            class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600"
          >
            <span>We'll start once you confirm your email address.{{ confirmLinkSent ? ' We\'ve emailed you a link.' : '' }}</span>
            <span
              v-if="confirmLink === 'sent'"
              role="status"
              class="font-medium text-gray-900"
            >Sent. Check your inbox.</span>
            <button
              v-else
              type="button"
              class="font-medium text-primary-700 hover:underline disabled:opacity-60"
              :disabled="confirmLink === 'sending'"
              @click="sendConfirmLink"
            >
              {{ confirmLinkSent ? 'Send it again' : 'Send me the link' }}
            </button>
            <span
              v-if="confirmLink === 'failed'"
              role="alert"
              class="text-red-700"
            >That didn't send. Please try again in a little while.</span>
          </div>
        </div>
        <AreaEmailSample
          :area-slug="selectedArea?.slug ?? null"
          :area-name="selectedArea?.name ?? null"
          :timezone="selectedArea?.timezone ?? null"
        />
      </section>

      <div class="pt-1">
        <UButton
          type="submit"
          color="primary"
          size="lg"
          class="w-full justify-center sm:w-auto"
          :loading="saving"
          :disabled="!selected"
        >
          Save and continue
        </UButton>

        <p
          id="choose-area-small-print"
          class="mt-3 text-xs leading-snug text-gray-500"
        >
          You can stop the email any time. We don't sell your details or share them with advertisers.
          <NuxtLink
            to="/privacy"
            target="_blank"
            class="text-primary-600 underline underline-offset-2"
          >
            Privacy
          </NuxtLink>
        </p>
      </div>
    </form>
  </div>
</template>
