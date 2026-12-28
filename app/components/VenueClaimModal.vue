<script setup lang="ts">
const props = defineProps<{
  venueId: string
  venueName: string
}>()

const open = defineModel<boolean>('open', { default: false })

const toast = useToast()
const submitting = ref(false)
const role = ref('owner')
const contactInfo = ref('')

const roleOptions = [
  { label: 'Owner', value: 'owner' },
  { label: 'Manager', value: 'manager' },
  { label: 'Booker', value: 'booker' },
]

async function handleSubmit() {
  submitting.value = true
  try {
    await $fetch(`/api/venues/${props.venueId}/claim`, {
      method: 'POST',
      body: {
        role: role.value,
        contactInfo: contactInfo.value || undefined,
      },
    })
    toast.add({
      title: 'Claim sent',
      description: 'We check each claim before giving anyone access.',
      color: 'success',
    })
    open.value = false
    role.value = 'owner'
    contactInfo.value = ''
  } catch (error: any) {
    toast.add({
      title: 'Your claim wasn\'t sent',
      description: error.data?.message || 'Please try again.',
      color: 'error',
    })
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="`Claim ${venueName}`"
    description="For people who own, run or book this venue."
  >
    <template #content>
      <form
        class="space-y-5 p-6 text-ink"
        @submit.prevent="handleSubmit"
      >
        <div>
          <h2 class="text-xl font-bold">
            Claim {{ venueName }}
          </h2>
          <p class="mt-1 text-mute">
            Do you own, run or book this venue? Tell us how you're connected and we'll check.
          </p>
        </div>
        <UFormField label="Your role">
          <USelect
            v-model="role"
            :items="roleOptions"
            class="w-full"
          />
        </UFormField>
        <UFormField
          label="Anything that helps us check"
          hint="Optional"
        >
          <UTextarea
            v-model="contactInfo"
            :rows="3"
          />
        </UFormField>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            @click="open = false"
          >
            Cancel
          </UButton>
          <UButton
            type="submit"
            :loading="submitting"
          >
            Send claim
          </UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>
