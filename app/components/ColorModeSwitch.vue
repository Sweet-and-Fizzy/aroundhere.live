<script setup lang="ts">
// Light, dark, or whatever the device is set to (the default, in nuxt.config).
// The choice is kept on this device. Radio buttons drawn as one outlined
// switch of the usual icons (monitor, sun, moon), the choice filled in ink.
// Each keeps its name for screen readers and as a tooltip.
const colorMode = useColorMode()

const choices = [
  { value: 'system', label: 'Match my device', icon: 'i-heroicons-computer-desktop' },
  { value: 'light', label: 'Light', icon: 'i-heroicons-sun' },
  { value: 'dark', label: 'Dark', icon: 'i-heroicons-moon' },
] as const
</script>

<template>
  <ClientOnly>
    <fieldset class="mode-switch">
      <legend class="sr-only">
        Light or dark
      </legend>
      <!-- The border is on this box, not the fieldset, whose legend would push
           the fill in from the edge -->
      <div class="mode-switch-track">
        <label
          v-for="choice in choices"
          :key="choice.value"
          :title="choice.label"
        >
          <input
            v-model="colorMode.preference"
            type="radio"
            name="color-mode"
            class="mode-switch-radio"
            :value="choice.value"
          >
          <UIcon
            :name="choice.icon"
            class="size-4 pointer-events-none"
            aria-hidden="true"
          />
          <span class="sr-only">{{ choice.label }}</span>
        </label>
      </div>
    </fieldset>
  </ClientOnly>
</template>

<style scoped>
.mode-switch {
  display: inline-block;
  margin: 0;
  padding: 0;
  border: 0;
  min-inline-size: 0;
}

.mode-switch-track {
  display: inline-flex;
  border: 1.5px solid var(--look-ink);
  border-radius: 0.375rem;
  overflow: hidden;
}

.mode-switch label {
  position: relative;
  display: flex;
  align-items: center;
  /* 32px squares: small in the footer, still past the 24px a tap needs */
  width: 2rem;
  height: 2rem;
  justify-content: center;
  color: var(--look-ink);
  cursor: pointer;
  transition: background-color 0.14s;
}

/* The radio itself, unseen, covers its whole square: a press lands on it */
.mode-switch-radio {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.mode-switch label + label {
  border-left: 1.5px solid var(--look-ink);
}

.mode-switch label:hover {
  background: var(--look-marker);
  color: var(--look-on-marker);
}

.mode-switch label:has(input:checked) {
  background: var(--look-ink);
  color: var(--look-on-ink);
}

/* The hidden radio takes the focus; its label shows the ring */
.mode-switch label:has(input:focus-visible) {
  outline: 3px solid var(--look-focus);
  outline-offset: -3px;
}
</style>
