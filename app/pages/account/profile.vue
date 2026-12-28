<script setup lang="ts">
import { nextTick } from 'vue'
import type { SaveState } from '~/lib/accountSettings'

useSeoMeta({ title: 'Profile - AroundHere.live' })

const { preferences, failed, refresh, save } = useAccountPreferences()
const { clear: clearSession } = useUserSession()
const route = useRoute()
const router = useRouter()
const toast = useToast()

// The link in the confirming email lands here once the address has changed
const emailChanged = ref(false)
onMounted(() => {
  if (route.query.emailChanged !== 'true') return
  emailChanged.value = true
  router.replace({ query: {} })
})

const name = ref('')
const nameState = ref<SaveState>('idle')
// Set while the box holds something typed and not saved, which is left alone
const typed = ref(false)
watch(preferences, (p) => {
  if (p && !typed.value) name.value = p.displayName ?? ''
}, { immediate: true })

// A save can fail after the person has moved on, where this page can't say so
let open = true
onBeforeUnmount(() => { open = false })

async function saveName() {
  nameState.value = 'saving'
  const sent = name.value
  try {
    await save({ displayName: sent.trim() })
    // Still typed if more was added while saving
    typed.value = name.value !== sent
    nameState.value = typed.value ? 'idle' : 'saved'
  } catch {
    nameState.value = 'failed'
    if (!open) toast.add({ title: 'Your name didn\'t save. Please try again.', color: 'error' })
  }
}

const changing = ref(false)
const newEmail = ref('')
const sending = ref(false)
const sentTo = ref<string | null>(null)
const emailError = ref<string | null>(null)

async function changeEmail() {
  sending.value = true
  emailError.value = null
  try {
    await $fetch('/api/user/change-email', { method: 'POST', body: { newEmail: newEmail.value } })
    sentTo.value = newEmail.value
    await stopChanging()
  } catch (e: unknown) {
    emailError.value = (e as { data?: { message?: string } }).data?.message || 'That didn\'t send. Please try again.'
  } finally {
    sending.value = false
  }
}

 
const changeButton = ref<HTMLButtonElement | null>(null)

async function stopChanging() {
  changing.value = false
  newEmail.value = ''
  emailError.value = null
  // The form it was in is gone, so focus goes back to where it started
  await nextTick()
  changeButton.value?.focus()
}

async function signOut() {
  await $fetch('/api/auth/logout', { method: 'POST' })
  // Clear the session in the browser too, so the header stops showing the account
  await clearSession()
  await navigateTo('/')
}
</script>

<template>
  <div class="max-w-2xl">
    <h1 class="font-display text-3xl font-bold leading-tight">
      Profile
    </h1>
    <!-- Always there, so a screen reader hears the message arrive -->
    <div role="status">
      <p
        v-if="emailChanged"
        class="look-on-soft mt-4 rounded-md border-l-4 border-ink bg-soft px-4 py-3"
      >
        Your email address has been changed.
      </p>
    </div>

    <AccountLoading
      v-if="!preferences"
      :failed="failed"
      @retry="refresh()"
    />
    <div
      v-else
      class="mt-2"
    >
      <AccountSection
        heading="Name"
        heading-id="profile-name"
        :state="nameState"
      >
        <form
          class="flex max-w-md gap-2"
          @submit.prevent="saveName"
        >
          <UInput
            v-model="name"
            aria-labelledby="profile-name"
            autocomplete="name"
            @update:model-value="typed = true; nameState = nameState === 'saving' ? 'saving' : 'idle'"
          />
          <UButton
            type="submit"
            color="neutral"
            variant="outline"
            :loading="nameState === 'saving'"
          >
            Save
          </UButton>
        </form>
      </AccountSection>

      <AreaSetting />
      <ExtraAreasSetting />

      <AccountSection
        heading="Email address"
        heading-id="profile-email"
        about="Where your emails go, and what you sign in with."
      >
        <form
          v-if="changing"
          class="max-w-md space-y-3"
          @submit.prevent="changeEmail"
        >
          <UFormField
            label="New email address"
            help="We'll send it a link. Your address changes when you open that link."
            :error="emailError ?? undefined"
          >
            <UInput
              v-model="newEmail"
              type="email"
              required
              autocomplete="email"
              autofocus
            />
          </UFormField>
          <div class="flex gap-2">
            <UButton
              type="submit"
              :loading="sending"
              :disabled="!newEmail || newEmail === preferences.email"
            >
              Send the link
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              @click="stopChanging"
            >
              Cancel
            </UButton>
          </div>
        </form>
        <div v-else>
          <p class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span class="min-w-0 break-words">{{ preferences.email }}</span>
            <button
              ref="changeButton"
              type="button"
              class="look-link"
              @click="changing = true; sentTo = null"
            >
              Change
            </button>
          </p>
        </div>
        <div role="status">
          <p v-if="sentTo && !changing">
            We sent a link to {{ sentTo }}. Open it to finish the change.
          </p>
        </div>
      </AccountSection>

      <section class="border-t border-line py-6">
        <UButton
          color="neutral"
          variant="outline"
          @click="signOut"
        >
          Sign out
        </UButton>
      </section>
    </div>
  </div>
</template>
