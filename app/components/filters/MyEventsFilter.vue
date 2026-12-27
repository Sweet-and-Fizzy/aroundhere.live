<script setup lang="ts">
const props = defineProps<{
  modelValue: string | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string | null]
}>()

const options = [
  { label: 'All saved', value: 'all', icon: 'i-heroicons-calendar' },
  { label: 'Interested', value: 'interested', icon: 'i-heroicons-star' },
  { label: 'Going', value: 'going', icon: 'i-heroicons-check-circle' },
]

function isSelected(value: string): boolean {
  return props.modelValue === value
}

function toggle(value: string) {
  if (isSelected(value)) {
    emit('update:modelValue', null)
  } else {
    emit('update:modelValue', value)
  }
}
</script>

<template>
  <div class="space-y-2">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="look-choice flex w-full items-center gap-2 text-left"
      :aria-pressed="isSelected(option.value)"
      @click="toggle(option.value)"
    >
      <UIcon
        :name="option.icon"
        class="w-4 h-4"
        aria-hidden="true"
      />
      {{ option.label }}
    </button>

    <p class="mt-2 text-sm text-mute">
      Events you've marked as interested or going.
    </p>
  </div>
</template>
