<script setup lang="ts">
// Light, dark, or whatever the device is set to. The choice is kept on this device.
const colorMode = useColorMode()

const choices = [
  { value: 'system', label: 'Match my device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const
</script>

<template>
  <ClientOnly>
    <fieldset class="inline-flex items-center gap-3">
      <legend class="sr-only">
        Light or dark
      </legend>
      <label
        v-for="choice in choices"
        :key="choice.value"
        class="inline-flex items-center gap-1.5 cursor-pointer"
      >
        <input
          v-model="colorMode.preference"
          type="radio"
          name="color-mode"
          :value="choice.value"
          class="accent-ink"
        >
        <span>{{ choice.label }}</span>
      </label>
    </fieldset>
  </ClientOnly>
</template>
