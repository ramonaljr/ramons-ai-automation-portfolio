import { expect, test } from '@playwright/test'

/**
 * The Portfolio section swaps between a scrolling rail and a grid on desktop.
 * The grid once stayed invisible after a swap, so these check that the cards
 * can be seen, not only that they exist.
 */
test.use({ viewport: { width: 1440, height: 900 } })

for (const [button, cards] of [
  ['Grid', 16],
  ['Zapier', 2],
  ['Make', 2]
] as const) {
  test(`choosing ${button} shows its projects`, async ({ page }) => {
    await page.goto('/#portfolio')

    const work = page.locator('#portfolio')

    await expect(work.locator('.wk-pan-track')).toBeVisible()
    await work.getByRole('button', { name: new RegExp(`^${button}`) }).click()

    await expect(work.locator('.wk-gallery .wk-card')).toHaveCount(cards)
    await expect(work.locator('.wk-gallery .wk-card').first()).toHaveCSS('opacity', '1')
    await expect(work.locator('.wk-gallery .wk-card').first()).toBeInViewport()
    await expect(work.locator('.work-toolbar')).toBeInViewport()
  })
}

for (const path of ['/', '/services', '/blog']) {
  test(`the first Tab stop on ${path} skips the menu`, async ({ page }) => {
    await page.goto(path)
    await page.keyboard.press('Tab')
    await expect(page.locator('.skip-link')).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(page.locator('#page-content')).toBeFocused()

    // The next stop is in the page itself, past every menu link.
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.site-nav, .skip-link')))).toBe(false)
  })
}
