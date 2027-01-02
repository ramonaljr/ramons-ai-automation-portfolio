import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

const DEMOS = [
  {
    path: '/agent-demo',
    name: 'Brightfold Solar',
    askQuery: 'What is the battery price?',
    askAnswerMatch: /8,200|9,800/i
  },
  {
    path: '/accounting-demo',
    name: 'Alder & Finch Accounting',
    askQuery: 'Why was 0619-E skipped?',
    askAnswerMatch: /0619-E|1601-EQ/i
  },
  {
    path: '/clinic-demo',
    name: 'Kalinaw Dental & Aesthetics',
    askQuery: 'What is required for Maxicare?',
    askAnswerMatch: /Maxicare/i
  }
] as const

for (const demo of DEMOS) {
  test(`${demo.name} (${demo.path}): Brain & Memory, optional integration, and Emergency Pause`, async ({ page }) => {
    const consoleErrors: string[] = []
    const pageErrors: string[] = []

    page.on('console', msg => {
      if (msg.type() !== 'error') return
      const text = msg.text()
      const url = msg.location()?.url ?? ''

      // Ignore Vercel runtime-injected analytics scripts that 404 under local `next start`.
      if (url.includes('/_vercel/') || text.includes('/_vercel/')) return
      consoleErrors.push(text)
    })
    page.on('pageerror', err => {
      pageErrors.push(err.message)
    })

    await page.goto(demo.path)

    // Sidebar shows Brain & Memory with an SVG icon
    const brainNav = page.locator('nav').getByRole('button', { name: /Brain & Memory/i })

    await expect(brainNav).toBeVisible()
    await expect(brainNav.locator('svg').first()).toBeVisible()

    // Open Brain & Memory
    await brainNav.click()
    await expect(page.getByRole('heading', { name: 'Brain & Memory', exact: true })).toBeVisible()

    // Promote a proposed memory and verify proposed counter updates cleanly
    const promoteButton = page.getByRole('button', { name: /Approve & promote/i }).first()

    await expect(promoteButton).toBeVisible()
    const beforeCount = await page.getByRole('button', { name: /Approve & promote/i }).count()

    await promoteButton.click()
    await expect(page.getByRole('button', { name: /Approve & promote/i })).toHaveCount(beforeCount - 1)

    // Inline editing on the unlocked owner rule
    const editBtn = page.getByRole('button', { name: /^Edit rule /i }).first()

    await expect(editBtn).toBeVisible()
    await editBtn.click()
    const ruleTextarea = page.locator('textarea[aria-label^="Edit rule "]').first()

    await expect(ruleTextarea).toBeVisible()
    const updatedText = `${await ruleTextarea.inputValue()} (verified)`

    await ruleTextarea.fill(updatedText)
    await page.getByRole('button', { name: /^Save$/i }).click()
    await expect(page.getByText('(verified)')).toBeVisible()

    // Switch to Ask AI Team tab and verify input works
    await page.getByRole('tab', { name: 'Ask AI Team' }).click()
    const askInput = page.getByRole('textbox', { name: 'Ask a question grounded in Brain memory' })

    await expect(askInput).toBeVisible()
    await askInput.fill(demo.askQuery)
    await page.getByRole('button', { name: /Ask team/i }).click()
    await expect(page.getByText('Cited Brain Memory Layers')).toBeVisible()
    await expect(page.locator('#bfs-main-content')).toContainText(demo.askAnswerMatch)

    // Open #links -> + Add integration modal and verify at least 1 optional connector renders
    await page.goto(`${demo.path}#links`)
    await page.getByRole('button', { name: /Add integration/i }).click()
    const dialog = page.getByRole('dialog', { name: 'Add a connector' })

    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Connect' }).first()).toBeVisible()
    await expect(dialog.getByText('All sample integrations are already connected.')).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Open #settings -> Safety & Governance -> Emergency Pause ON -> check banner -> check #agents -> toggle OFF
    await page.goto(`${demo.path}#settings`)
    await page.getByRole('tab', { name: 'Safety & Governance' }).click()
    const pauseToggle = page.getByRole('switch', { name: 'Emergency Pause All AI Agents' })

    await expect(pauseToggle).toBeVisible()
    await pauseToggle.click()
    await expect(page.getByText(/Emergency pause/i).first()).toBeVisible()

    await page.goto(`${demo.path}#agents`)
    await expect(page.getByText('Paused').first()).toBeVisible()

    await page.goto(`${demo.path}#settings`)
    await page.getByRole('tab', { name: 'Safety & Governance' }).click()
    await page.getByRole('switch', { name: 'Emergency Pause All AI Agents' }).click()
    await expect(page.getByRole('switch', { name: 'Emergency Pause All AI Agents' })).toHaveAttribute(
      'aria-checked',
      'false'
    )

    expect(consoleErrors, `${demo.path} console errors`).toEqual([])
    expect(pageErrors, `${demo.path} page errors`).toEqual([])
  })
}

test('landing /#work-agents switcher, 6 preview tabs, and ?v=2 images load cleanly', async ({ page }) => {
  await page.goto('/#work-agents')

  const companyTabs = page.getByRole('tablist', { name: 'Sample company dashboards' })

  await expect(companyTabs).toBeVisible()

  for (const companyName of [
    'Brightfold Solar',
    'Alder & Finch Accounting',
    'Kalinaw Dental & Aesthetics'
  ]) {
    await companyTabs.getByRole('tab', { name: companyName }).click()
    await expect(companyTabs.getByRole('tab', { name: companyName })).toHaveAttribute('aria-selected', 'true')

    const previewTablist = page.locator('#portfolio [role="tabpanel"]:not([hidden]) [role="tablist"]').nth(1)

    await expect(previewTablist.getByRole('tab')).toHaveCount(6)

    const loadedImgs = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLImageElement>('img[src*="dashboard/"]')]
        .filter(img => img.src.includes('?v=2'))
        .map(img => ({ src: img.getAttribute('src') ?? '', naturalWidth: img.naturalWidth }))
    )

    expect(loadedImgs.length).toBeGreaterThanOrEqual(6)
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLImageElement>('img[src*="dashboard/"][src*="?v=2"]')]
            .some(img => img.offsetParent !== null && img.naturalWidth > 0)
        )
      )
      .toBe(true)
  }
})
