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

test('every homepage link to a section has a section to land on', async ({ page }) => {
  await page.goto('/')

  const missing = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"], a[href^="/#"]')]
      .map(link => link.hash.slice(1))
      .filter(id => id && !document.getElementById(id))
  )

  expect(missing).toEqual([])
})

test('an old link to the process goes to it on Services', async ({ page }) => {
  await page.goto('/#process')
  await page.waitForURL('**/services#process')
  await expect(page.locator('#process h2')).toBeInViewport()
})

test('the career roles stay folded until asked for', async ({ page }) => {
  await page.goto('/')

  const toggle = page.locator('.career-toggle')
  const role = page.locator('#career-roles .sheet-row').first()

  await expect(role).toBeHidden()
  await toggle.click()
  await expect(role).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await toggle.click()
  await expect(role).toBeHidden()
})

for (const path of ['/#experience', '/']) {
  test(`the career history link opens the roles from ${path}`, async ({ page }) => {
    await page.goto(path)

    if (path === '/') {
      // Pressed in place: Playwright's own jump to the link would still be
      // gliding when the page starts its glide to the section.
      await expect(page.locator('.wk-pan-track')).toBeVisible()
      await page.waitForLoadState('networkidle')
      await page.locator('.about-career-link').evaluate((link: HTMLAnchorElement) => link.click())
    }

    await expect(page.locator('#career-roles .sheet-row').first()).toBeVisible()
    await expect(page.locator('#experience .career-head')).toBeInViewport()
  })
}

for (const id of ['about', 'services', 'engagement', 'faq', 'contact']) {
  test(`opening /#${id} stops at that section`, async ({ page }) => {
    await page.goto(`/#${id}`)
    await expect(page.locator('.wk-pan-track')).toBeVisible()

    // The start of the section, give or take the floating nav's height.
    await expect
      .poll(() => page.locator(`#${id}`).evaluate(el => Math.abs(Math.round(el.getBoundingClientRect().top))))
      .toBeLessThan(110)
  })
}
