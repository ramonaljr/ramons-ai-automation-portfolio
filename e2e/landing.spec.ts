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

for (const id of ['about', 'services', 'process', 'engagement', 'faq', 'contact']) {
  test(`opening /#${id} stops at that section`, async ({ page }) => {
    await page.goto(`/#${id}`)
    await expect(page.locator('.wk-pan-track')).toBeVisible()

    // The start of the section, give or take the floating nav's height.
    await expect
      .poll(() => page.locator(`#${id}`).evaluate(el => Math.abs(Math.round(el.getBoundingClientRect().top))))
      .toBeLessThan(110)
  })
}

for (const height of [900, 789, 720, 650]) {
  test(`every project card fits a ${height}px tall window`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height })
    await page.goto('/#portfolio')
    await expect(page.locator('.wk-rail-arrows')).toBeVisible()

    await page.locator('.wk-pan-track').evaluate(track => {
      window.scrollTo({ top: track.getBoundingClientRect().top + window.scrollY + 2, behavior: 'instant' })
    })

    await expect
      .poll(() =>
        page.locator('.wk-card--rail .wk-foot').evaluateAll(feet => {
          const lowest = Math.max(...feet.map(foot => foot.getBoundingClientRect().bottom))

          return lowest <= window.innerHeight
        })
      )
      .toBe(true)
  })
}

test('the arrows move one project at a time and stop at the ends', async ({ page }) => {
  await page.goto('/#portfolio')

  const next = page.getByRole('button', { name: 'Next project' })
  const cards = page.locator('.wk-card--rail')
  const left = (index: number) => cards.nth(index).evaluate(card => Math.round(card.getBoundingClientRect().left))

  await expect(next).toBeVisible()
  await expect(page.getByRole('button', { name: 'Previous project' })).toHaveAttribute('aria-disabled', 'true')

  // The page above still shifts a little as it finishes loading, which would
  // move the target mid-glide. Hold the rail at its start until that is over.
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(1500)
  await page.locator('.wk-pan-track').evaluate(track => {
    window.scrollTo({ top: track.getBoundingClientRect().top + window.scrollY, behavior: 'instant' })
  })

  // Where the first card rests; each press should bring the next card there.
  // One pixel of scroll moves the rail nearly three, so it lands within a few.
  const rest = await cards.first().evaluate(card => (card as HTMLElement).offsetLeft)

  await expect.poll(async () => Math.abs((await left(0)) - rest)).toBeLessThan(8)

  await next.click()
  await expect.poll(async () => Math.abs((await left(1)) - rest)).toBeLessThan(8)
  await next.click()
  await expect.poll(async () => Math.abs((await left(2)) - rest)).toBeLessThan(8)
})

test('Back closes a project and keeps the place and focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await page.goto('/#portfolio')

  const card = page.locator('.wk-select').nth(3)
  const dialog = page.getByRole('dialog', { name: 'AI Appointment Setter' })

  await page.waitForLoadState('networkidle')
  await card.click()
  await expect(dialog).toBeVisible()

  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(card).toBeFocused()
  await expect(card).toBeInViewport()

  await page.goForward()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('the card figures are in the page before any script runs', async ({ request }) => {
  const html = await (await request.get('/')).text()
  const figures = [...html.matchAll(/class="wk-outcome"><strong[^>]*>([^<]*)</g)].map(match => match[1])

  expect(figures).toHaveLength(16)
  expect(figures).not.toContain('0')
})

test('the foot of a tab leads back up to another one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await page.goto('/#portfolio')
  await page.getByRole('tab', { name: /Custom Web/ }).click()
  await page.getByRole('button', { name: 'See multi-AI systems' }).click()

  await expect(page.locator('#work-agents')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#work-agents')).toBeInViewport()
})
