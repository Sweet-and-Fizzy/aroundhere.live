<script setup lang="ts">
import { footerArea } from '~/lib/area'

// The footer's quiet way to see and change the home area from any page. It
// changes what this device shows; an account's own area is changed in settings.
const { loggedIn } = useUserSession()
const { areas, current, choose } = useArea()

const view = computed(() => footerArea(areas.value, current.value))

const open = ref(false)
const picked = ref<string | null>(null)
const form = ref<HTMLElement | null>(null)

// Each time it opens, it starts on the current area
watch(open, (isOpen) => {
  if (isOpen) picked.value = current.value?.id ?? null
})

// Focus starts on the checked radio, where arrow keys move the choice
function focusChecked(event: Event) {
  const radio = form.value?.querySelector<HTMLInputElement>('input[type="radio"]:checked')
  if (!radio) return
  event.preventDefault()
  radio.focus()
}

function confirm() {
  const area = areas.value.find(a => a.id === picked.value)
  // Choosing the current area again brings the list back to it
  if (area) choose(area)
  open.value = false
}
</script>

<template>
  <p v-if="view">
    <span class="sr-only">Showing events around </span>{{ view.name }}
    <template v-if="view.canChange">
      <span
        class="mx-2"
        aria-hidden="true"
      >·</span>
      <UModal
        v-model:open="open"
        title="Change area"
        description="Choose the area whose events you see on this device."
        :content="{ onOpenAutoFocus: focusChecked }"
      >
        <button
          type="button"
          class="underline hover:text-gray-700 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-700"
        >
          Change area
        </button>

        <template #content>
          <form
            ref="form"
            class="p-6 space-y-4 text-left text-gray-900"
            @submit.prevent="confirm"
          >
            <fieldset class="space-y-1">
              <legend class="text-lg font-semibold mb-2">
                Show events around
              </legend>
              <label
                v-for="option in view.options"
                :key="option.id"
                class="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer hover:bg-gray-100 has-checked:bg-gray-100 has-checked:font-medium"
              >
                <input
                  v-model="picked"
                  type="radio"
                  name="area"
                  class="size-4"
                  :value="option.id"
                >
                {{ option.label }}
              </label>
            </fieldset>

            <p
              v-if="loggedIn"
              class="text-sm text-gray-600"
            >
              This changes what you see here. Your account's area is in
              <NuxtLink
                to="/settings"
                class="underline"
                @click="open = false"
              >settings</NuxtLink>.
            </p>

            <div class="flex justify-end gap-2">
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                @click="open = false"
              >
                Cancel
              </UButton>
              <UButton type="submit">
                Show this area
              </UButton>
            </div>
          </form>
        </template>
      </UModal>
    </template>
  </p>
</template>
