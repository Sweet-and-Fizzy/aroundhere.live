import { describe, it, expect } from 'vitest'
import { createApp, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import SiteNavLink from '../SiteNavLink'

// Renders the header's link for real, on a real router, since what ends up on the
// <a> depends on how the link's own attributes and the router's combine
async function render(path: string, to: string) {
  const page = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/venues', '/venues/:slug', '/events/:slug', '/contact'].map(p => ({ path: p, component: page })),
  })
  await router.push(path)
  await router.isReady()
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(SiteNavLink, { link: { label: 'Link', to }, activeClass: 'is-active', class: 'base' }),
  })
  app.use(router)
  app.mount(host)
  return host.querySelector('a')!
}

describe('a header link', () => {
  it('is announced as the current page when its own page is open', async () => {
    const a = await render('/venues', '/venues')
    expect(a.getAttribute('aria-current')).toBe('page')
    expect(a.className).toContain('is-active')
    expect(a.className).toContain('base')
  })

  it('is announced as current, though not the page, on a page beneath it', async () => {
    expect((await render('/venues/iron-horse', '/venues')).getAttribute('aria-current')).toBe('true')
    const events = await render('/events/darlingside', '/')
    expect(events.getAttribute('aria-current')).toBe('true')
    expect(events.className).toContain('is-active')
  })

  it('is not announced as current anywhere else', async () => {
    const a = await render('/contact', '/venues')
    expect(a.hasAttribute('aria-current')).toBe(false)
    expect(a.className).not.toContain('is-active')
    expect(a.getAttribute('href')).toBe('/venues')
    expect(a.textContent).toBe('Link')
  })
})
