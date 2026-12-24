import { defineComponent, h, type PropType } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { linkState, type NavLink } from '../lib/siteNav'

// One link in the shared header or its phone menu, marked when it is the current
// page or the section the current page is in. A render function on the router's
// own link, so it can be tested without the Nuxt build.
export default defineComponent({
  name: 'SiteNavLink',
  props: {
    link: { type: Object as PropType<NavLink>, required: true },
    activeClass: { type: String, default: '' },
  },
  setup(props, { slots }) {
    const route = useRoute()
    return () => {
      const state = linkState(props.link.to, route.path)
      return h(RouterLink, {
        to: props.link.to,
        class: state ? props.activeClass : undefined,
        // Set for the exact page too: an attribute passed as undefined would wipe out the router's own
        'aria-current': state === 'page' ? 'page' : state === 'section' ? 'true' : undefined,
      }, () => slots.default?.() ?? props.link.label)
    }
  },
})
