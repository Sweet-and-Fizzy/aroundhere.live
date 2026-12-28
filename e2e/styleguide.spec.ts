import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// The pattern page shows every shared piece (buttons, fields, choices, messages),
// so checking it checks the theme each page is built from.

test.beforeEach(async ({ page }) => {
  // Test runs must not show up in the site's visitor statistics
  await page.route(/googletagmanager\.com|google-analytics\.com/, route => route.abort())
  await page.goto('/styleguide')
  await expect(page.getByRole('heading', { level: 1, name: 'Pattern sheet' })).toBeVisible()
})

test('has no accessibility failures at WCAG 2.2 AA', async ({ page }) => {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()

  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test('follows the device into dark mode', async ({ page, colorScheme }) => {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  expect(isDark).toBe(colorScheme === 'dark')

  await expect(page.locator('body')).toHaveCSS('background-color', colorScheme === 'dark' ? 'rgb(17, 19, 23)' : 'rgb(255, 255, 255)')
})

test('lets the visitor choose dark over the device setting, and remembers it', async ({ page, colorScheme }) => {
  const other = colorScheme === 'dark' ? 'Light' : 'Dark'
  await page.getByRole('radio', { name: other, exact: true }).check()
  await expect(page.locator('html')).toHaveClass(new RegExp(other.toLowerCase()))

  await page.reload()
  await expect(page.locator('html')).toHaveClass(new RegExp(other.toLowerCase()))
})

test('the first Tab reaches a skip link that moves to the main content', async ({ page }) => {
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to the main content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()

  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#main-content$/)
})

test('shows a green focus ring on a field reached by keyboard', async ({ page, colorScheme }) => {
  const field = page.getByLabel('Name')
  await field.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(field).toBeFocused()

  await expect(field).toHaveCSS('outline-color', colorScheme === 'dark' ? 'rgb(9, 255, 22)' : 'rgb(6, 154, 15)')
  await expect(field).toHaveCSS('outline-style', 'solid')
})

test('a switch that is on has a green knob', async ({ page }) => {
  const knob = page.getByRole('switch', { name: 'Artist alerts' }).locator('span').first()
  await expect(knob).toHaveCSS('background-color', 'rgb(9, 255, 22)')
})

test('a button that cannot be used keeps its colours when pointed at', async ({ page, colorScheme }) => {
  const button = page.getByRole('button', { name: 'Not available' })
  const ink = colorScheme === 'dark' ? 'rgb(241, 241, 238)' : 'rgb(21, 23, 28)'
  await button.hover({ force: true })
  await expect(button).toHaveCSS('color', ink)
  await expect(button).not.toHaveCSS('background-color', 'rgb(255, 252, 68)')
})

// The logo in the header, whose bars animate on every page.
const logoBars = 'header .vu-bar'
const dimmedBars = (page: import('@playwright/test').Page) =>
  page.locator(logoBars).evaluateAll(bars => bars.filter(bar => bar.getAttribute('opacity') !== '1').length)

test.describe('when the device asks for less motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the logo bars all show and hold still', async ({ page }) => {
    await page.goto('/how-it-works')
    await expect(page.locator(logoBars).first()).toBeVisible()
    await page.waitForTimeout(700)
    expect(await dimmedBars(page)).toBe(0)
  })
})

test('the logo bars move when motion is allowed', async ({ page }) => {
  await page.goto('/how-it-works')
  await expect(page.locator(logoBars).first()).toBeVisible()
  await expect.poll(() => dimmedBars(page), { timeout: 4000 }).toBeGreaterThan(0)
})

test('shows a poster card, and a typeset card where there is no poster', async ({ page }) => {
  const withPoster = page.locator('.look-card').filter({ hasText: 'An Example Night' })
  await expect(withPoster.locator('img')).toBeVisible()
  await expect(withPoster.getByRole('heading', { level: 3 })).toBeVisible()
  await expect(withPoster).toContainText('8:00 PM at The Example Room, Sampleton')

  // With no poster the title is set on the card itself, once
  const typeset = page.locator('.look-card').filter({ hasText: 'Placeholder Trio' })
  await expect(typeset.locator('.look-typeset-title')).toHaveText('Placeholder Trio')
  await expect(typeset.locator('.look-typeset-kind')).toHaveText('Live Music')
})

test('lifts a poster off an orange block when the card is focused', async ({ page }) => {
  const card = page.locator('.look-card').filter({ hasText: 'An Example Night' })
  await card.focus()
  await expect(card.locator('img')).toHaveCSS('box-shadow', 'rgb(235, 100, 0) 8px 8px 0px 0px')
})

test('reads a list row as its title, with the price cut to the first amount', async ({ page }) => {
  const row = page.locator('.look-row').filter({ hasText: 'An Example Night' })
  // The link is named by the title alone, though it covers the whole row
  await expect(row.getByRole('link')).toHaveAccessibleName('An Example Night')
  // Each cell starts with a comma that only screen readers hear
  await expect(row.locator('.look-row-price')).toHaveText(', $20')
  await expect(page.locator('.look-row').filter({ hasText: 'Placeholder Comedy Hour' }).locator('.look-row-what')).toHaveText(', Comedy')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('the filter bar opens a part of the filters in a sheet and returns focus when it closes', async ({ page }) => {
    const bar = page.getByRole('group', { name: 'Filters' })
    const when = bar.getByRole('button', { name: /^When/ })
    await expect(when).toHaveText(/Any day/)

    await when.click()
    const sheet = page.getByRole('dialog', { name: 'When' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('button', { name: /^Show/ })).toBeVisible()

    const results = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])

    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(when).toBeFocused()
  })

  test('the filter bar holds the choice between posters and a list', async ({ page }) => {
    const choice = page.locator('.look-phonebar').getByRole('group', { name: 'How events are shown' })
    await choice.getByRole('button', { name: 'List' }).click()
    await expect(choice.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
  })
})
