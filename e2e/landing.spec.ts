import { expect, test, type Page } from '@playwright/test'

/**
 * The Portfolio section swaps between a scrolling rail and a grid on desktop.
 * The grid once stayed invisible after a swap, so these check that the cards
 * can be seen, not only that they exist.
 */
test.use({ viewport: { width: 1440, height: 900 } })

const openRail = async (page: Page) => {
  await page.getByRole('button', { name: 'Scroll rail' }).click()
  await expect(page.locator('.wk-rail-arrows')).toBeVisible()
}

test('the projects open as a grid', async ({ page }) => {
  await page.goto('/#portfolio')

  await expect(page.getByRole('button', { name: /^Grid/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.wk-gallery .wk-card')).toHaveCount(16)
  await expect(page.locator('.wk-pan-track')).toHaveCount(0)
})

for (const [button, cards] of [
  ['Grid', 16],
  ['Zapier', 2],
  ['Make', 2]
] as const) {
  test(`choosing ${button} shows its projects`, async ({ page }) => {
    await page.goto('/#portfolio')

    const work = page.locator('#portfolio')

    await openRail(page)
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
      await expect(page.getByRole('button', { name: 'Scroll rail' })).toBeVisible()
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
    await expect(page.getByRole('button', { name: 'Scroll rail' })).toBeVisible()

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
    await openRail(page)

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
  await openRail(page)

  const next = page.getByRole('button', { name: 'Next project' })
  const cards = page.locator('.wk-card--rail')
  const left = (index: number) => cards.nth(index).evaluate(card => Math.round(card.getBoundingClientRect().left))

  await expect(page.getByRole('button', { name: 'Previous project' })).toHaveAttribute('aria-disabled', 'true')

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

for (const width of [1803, 1440, 390]) {
  test(`every kind of project lines up with the tabs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/#portfolio')

    for (const [tab, content] of [
      ['AI Automation', '.wk-gallery'],
      ['Custom Web', '.wk-tab-head + div'],
      ['Multi-AI', '.wk-panel--agents > div']
    ] as const) {
      await page.getByRole('tab', { name: new RegExp(tab) }).click()

      const panel = page.locator(`#portfolio ${content}`)

      await expect(panel).toBeVisible()

      // Side edges match the foot row, which spans the section's full column.
      await expect
        .poll(() =>
          panel.evaluate(node => {
            const box = node.getBoundingClientRect()
            const column = document.querySelector('.wk-foot-row')!.getBoundingClientRect()

            return Math.round(Math.abs(box.left - column.left) + Math.abs(box.right - column.right))
          })
        )
        .toBe(0)

      // Both read in one go: the page may still be gliding.
      const gap = await page.locator('#portfolio').evaluate(section => {
        const tabs = section.querySelector('.wk-tabs')?.getBoundingClientRect().bottom ?? 0
        const top = section.querySelector('.wk-panel:not([hidden]) > *')?.getBoundingClientRect().top ?? 0

        return top - tabs
      })

      expect(gap).toBeGreaterThan(20)
    }
  })
}

/**
 * Headings are cut into lines for their entrance and put back when it ends. The
 * cut ones once stood up to 37px taller, so the page below jumped as each
 * entrance finished. Asking for reduced motion puts them all back at once.
 */
for (const width of [1440, 390]) {
  test(`cutting headings into lines moves nothing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)
    await expect(page.locator('#faq .split-line-mask').first()).toBeAttached()

    const cut = await page.evaluateHandle(() =>
      [...document.querySelectorAll<HTMLElement>('h2:has(.split-line-mask)')].map(heading => ({
        heading,
        height: heading.offsetHeight
      }))
    )

    expect(await cut.evaluate(list => list.length)).toBeGreaterThan(3)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.locator('h2 .split-line-mask')).toHaveCount(0)

    const moved = await cut.evaluate(list =>
      list
        .filter(({ heading, height }) => Math.abs(heading.offsetHeight - height) > 1)
        .map(({ heading, height }) => `${heading.textContent}: ${height} to ${heading.offsetHeight}`)
    )

    expect(moved).toEqual([])
  })
}
