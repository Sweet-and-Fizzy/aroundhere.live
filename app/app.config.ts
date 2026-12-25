// The component library's look. Colours come from the names in
// app/assets/css/look.css, so every component follows light and dark together.

// A button that can't be used keeps its resting colours when pointed at
const outlined = 'ring-[1.5px] ring-inset ring-ink text-ink bg-paper hover:bg-marker hover:text-on-marker active:bg-marker active:text-on-marker focus-visible:ring-ink disabled:hover:bg-paper disabled:hover:text-ink aria-disabled:hover:bg-paper aria-disabled:hover:text-ink'
const solid = 'bg-ink text-on-ink hover:bg-ink active:bg-ink hover:shadow-[inset_0_-4px_0_var(--look-marker)] disabled:bg-ink aria-disabled:bg-ink disabled:hover:shadow-none aria-disabled:hover:shadow-none'
const quiet = 'text-ink hover:bg-marker hover:text-on-marker active:bg-marker active:text-on-marker disabled:hover:bg-transparent disabled:hover:text-ink aria-disabled:hover:bg-transparent aria-disabled:hover:text-ink'
const tinted = 'bg-soft text-ink ring-0 hover:bg-marker hover:text-on-marker active:bg-marker active:text-on-marker disabled:hover:bg-soft disabled:hover:text-ink aria-disabled:hover:bg-soft aria-disabled:hover:text-ink'
const warning = 'ring-[1.5px] ring-inset ring-danger text-danger bg-paper hover:bg-danger hover:text-paper active:bg-danger active:text-paper focus-visible:ring-danger disabled:hover:bg-paper disabled:hover:text-danger aria-disabled:hover:bg-paper aria-disabled:hover:text-danger'

export default defineAppConfig({
  ui: {
    colors: {
      // Pages not yet restyled still use the blue scale by name (text-primary-600).
      // Components take their main colour from --ui-primary in look.css, which is ink.
      primary: 'blue',
      neutral: 'zinc',
    },
    // Enable all colors used for badges
    safelistColors: ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose', 'gray'],
    button: {
      slots: {
        base: 'font-semibold rounded-lg transition-colors',
      },
      // No button is coloured at rest: solid ink for a form's one main action (the
      // library's default), outlined for everything else.
      compoundVariants: [
        { color: 'neutral', variant: 'outline', class: outlined },
        { color: 'primary', variant: 'outline', class: outlined },
        { color: 'neutral', variant: 'solid', class: solid },
        { color: 'primary', variant: 'solid', class: solid },
        { color: 'neutral', variant: 'ghost', class: quiet },
        { color: 'primary', variant: 'ghost', class: quiet },
        { color: 'neutral', variant: 'link', class: quiet },
        { color: 'primary', variant: 'link', class: quiet },
        { color: 'neutral', variant: 'soft', class: tinted },
        { color: 'primary', variant: 'soft', class: tinted },
        { color: 'neutral', variant: 'subtle', class: tinted },
        { color: 'primary', variant: 'subtle', class: tinted },
        { color: 'error', variant: 'outline', class: warning },
      ],
    },
    input: {
      slots: {
        root: 'w-full',
        base: 'rounded-lg ring-[1.5px] placeholder:text-mute',
      },
    },
    textarea: {
      slots: {
        root: 'w-full',
        base: 'rounded-lg ring-[1.5px] placeholder:text-mute',
      },
    },
    select: {
      slots: {
        base: 'rounded-lg ring-[1.5px]',
      },
    },
    selectMenu: {
      slots: {
        base: 'rounded-lg ring-[1.5px]',
        input: 'placeholder:text-mute',
      },
    },
    // A switch that is on has a green knob on a black track, in both modes.
    switch: {
      slots: {
        base: 'ring-[1.5px] ring-ink bg-paper data-[state=unchecked]:bg-paper data-[state=checked]:bg-[#15171c] dark:data-[state=checked]:bg-[#111317] dark:data-[state=checked]:ring-on',
        thumb: 'bg-ink data-[state=unchecked]:bg-ink data-[state=checked]:bg-on',
      },
    },
  },
})
