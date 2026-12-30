// transform-gpu puts each button on whole pixels: Firefox trims the bottom line of an
// inset ring that starts between two.
// The component library's look. Colours come from the names in
// app/assets/css/look.css, so every component follows light and dark together.

// A button that can't be used keeps its resting colours when pointed at
const outlined = 'transform-gpu ring-[1.5px] ring-inset ring-ink text-ink bg-paper hover:bg-marker hover:text-on-marker active:bg-marker active:text-on-marker focus-visible:ring-ink disabled:hover:bg-paper disabled:hover:text-ink aria-disabled:hover:bg-paper aria-disabled:hover:text-ink'
// The ring is lost in the ink at rest; pointed at, it is the same outline as the other buttons
const solid = 'transform-gpu ring-[1.5px] ring-inset ring-ink bg-ink text-on-ink hover:bg-marker hover:text-on-marker active:bg-marker active:text-on-marker disabled:bg-ink aria-disabled:bg-ink disabled:hover:bg-ink disabled:hover:text-on-ink aria-disabled:hover:bg-ink aria-disabled:hover:text-on-ink'
const quiet = 'text-ink hover:bg-marker hover:text-on-marker active:bg-marker active:text-on-marker disabled:hover:bg-transparent disabled:hover:text-ink aria-disabled:hover:bg-transparent aria-disabled:hover:text-ink'
const tinted = 'bg-soft text-ink ring-0 hover:bg-marker hover:text-on-marker active:bg-marker active:text-on-marker disabled:hover:bg-soft disabled:hover:text-ink aria-disabled:hover:bg-soft aria-disabled:hover:text-ink'
const warning = 'transform-gpu ring-[1.5px] ring-inset ring-danger text-danger bg-paper hover:bg-danger hover:text-paper active:bg-danger active:text-paper focus-visible:ring-danger disabled:hover:bg-paper disabled:hover:text-danger aria-disabled:hover:bg-paper aria-disabled:hover:text-danger'

export default defineAppConfig({
  ui: {
    colors: {
      // Components take their main colour from --ui-primary in look.css, which is ink
      primary: 'zinc',
      success: 'zinc',
      info: 'zinc',
      neutral: 'zinc',
    },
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
    // A label is grey unless it asks for attention: yellow to look at, red for wrong
    badge: {
      compoundVariants: [
        ...(['solid', 'outline', 'soft', 'subtle'] as const).flatMap(variant => [
          ...(['success', 'info', 'primary', 'neutral'] as const).map(color => ({ color, variant, class: 'bg-soft text-ink ring-0' })),
          { color: 'warning' as const, variant, class: 'bg-marker text-on-marker ring-0' },
          { color: 'error' as const, variant, class: 'bg-paper text-danger ring ring-inset ring-danger' },
        ]),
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
