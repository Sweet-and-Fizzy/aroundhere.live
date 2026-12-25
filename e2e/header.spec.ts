import { expect, test } from '@playwright/test'

// The header, footer and back-to-top button are on every page. The pattern page
// stands in for all of them because it needs no database.

test.beforeEach(async ({ page }) => {
  await page.route(/googletagmanager\.com|google-analytics\.com/, route => route.abort())
})

test('the current page is underlined in yellow in the menu', async ({ page }) => {
  await page.goto('/how-it-works')
  const about = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' })
  await expect(about).toHaveAttribute('aria-current', 'page')
  await expect(about).toHaveCSS('background-size', '100% 2px')

  const venues = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Venues' })
  await expect(venues).toHaveCSS('background-size', '0px 2px')
})

test('the header is the same dark in light and dark mode', async ({ page, colorScheme }) => {
  await page.goto('/styleguide')
  await expect(page.locator('header').first()).toHaveCSS('background-color', colorScheme === 'dark' ? 'rgb(17, 19, 23)' : 'rgb(21, 23, 28)')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 } })

  test('the menu opens, closes on Escape and hands focus back to its button', async ({ page }) => {
    await page.goto('/styleguide')
    const menuButton = page.getByRole('button', { name: 'Menu', exact: true })
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)

    await menuButton.click()
    const menu = page.getByRole('dialog', { name: 'Menu' })
    await expect(menu.getByRole('link', { name: 'Venues' })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(menuButton).toBeFocused()
  })
})

test.describe('back to top', () => {
  test.use({ viewport: { width: 1100, height: 500 } })

  test('appears after a screen and a half and returns to the top', async ({ page }) => {
    await page.goto('/styleguide')
    const toTop = page.getByRole('button', { name: 'Back to top' })
    await expect(toTop).toHaveCount(0)

    // The page puts the scroll back to the top once as it finishes loading, so
    // scroll again until the button has seen it
    await expect(async () => {
      await page.evaluate(() => window.scrollTo(0, 900))
      await expect(toTop).toBeVisible({ timeout: 1000 })
    }).toPass()

    await toTop.click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await expect(toTop).toHaveCount(0)
  })
})
