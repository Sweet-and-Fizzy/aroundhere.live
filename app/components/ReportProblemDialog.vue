<script setup lang="ts">
import { REPORT_MESSAGE_LIMIT, reportReasons, type ReportKind } from '~~/shared/utils/reports'

// Report a problem with an event or a venue: what is wrong, and any details.
// Anyone can send one; staff see it on the admin reports page.
const props = defineProps<{
  kind: ReportKind
  id: string
  name: string
}>()

const open = defineModel<boolean>('open', { default: false })

const toast = useToast()
const reason = ref('')
const message = ref('')
const sending = ref(false)
const failure = ref('')

const reasons = computed(() => reportReasons(props.kind))

// An earlier failure is not shown again on reopening. What was chosen and
// typed stays until the report is sent, in case it was closed by mistake.
watch(open, (isOpen) => {
  if (isOpen) failure.value = ''
})

async function send() {
  if (!reason.value || sending.value) return
  sending.value = true
  failure.value = ''
  try {
    await $fetch(`/api/${props.kind}s/${props.id}/report`, {
      method: 'POST',
      body: { reason: reason.value, message: message.value || undefined },
    })
    open.value = false
    reason.value = ''
    message.value = ''
    toast.add({ title: 'Report sent', description: 'Thanks. We will look into it.', color: 'success' })
  } catch (error: unknown) {
    const status = (error as { statusCode?: number }).statusCode
    failure.value = status === 429
      ? 'Too many reports from here in the last hour. Try again later.'
      : 'The report did not send. Try again.'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Report a problem"
    :description="`What is wrong with ${name}`"
    :dismissible="!sending"
  >
    <template #content>
      <form
        class="p-6 space-y-4 text-left text-ink"
        @submit.prevent="send"
      >
        <fieldset class="space-y-1">
          <legend class="text-lg font-semibold mb-2">
            What is wrong with {{ name }}?
          </legend>
          <label
            v-for="option in reasons"
            :key="option.value"
            class="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer hover:bg-soft has-checked:bg-soft has-checked:font-medium"
          >
            <input
              v-model="reason"
              type="radio"
              name="reason"
              class="size-4 accent-ink"
              :value="option.value"
            >
            {{ option.label }}
          </label>
        </fieldset>

        <div>
          <label
            for="report-details"
            class="block text-sm font-medium mb-1"
          >
            Details, if you have them
          </label>
          <UTextarea
            id="report-details"
            v-model="message"
            :rows="3"
            :maxlength="REPORT_MESSAGE_LIMIT"
            class="w-full"
          />
        </div>

        <p
          v-if="failure"
          role="alert"
          class="text-sm text-danger"
        >
          {{ failure }}
        </p>

        <div class="flex justify-end gap-2">
          <UButton
            type="button"
            color="neutral"
            variant="outline"
            :disabled="sending"
            @click="open = false"
          >
            Cancel
          </UButton>
          <UButton
            type="submit"
            :loading="sending"
            :disabled="!reason"
          >
            Send report
          </UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>
