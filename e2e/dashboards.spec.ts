import { expect, test } from '@playwright/test'

// Signed-out checks run anywhere. The signed-in check runs only when E2E_EMAIL and E2E_PASSWORD are set for a
// test owner account; keep them in the shell or CI secrets, never in the repository.

test.describe('signed out', () => {
  test('the login page asks for an email and a password', async ({ page }) => {
    await page.goto('/login')
    await expect(page.locator('input[type="email"]')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toBeVisible()
    await expect(page.locator('button[type="submit"]')).toBeVisible()
  })

  test('Mission Control sends a signed-out visitor to the login page', async ({ page }) => {
    await page.goto('/dashboards/mission-control')
    await page.waitForURL(/\/login$/)
  })

  for (const path of ['overview', 'missions', 'capabilities', 'hub', 'tool-calls']) {
    test(`the Mission Control ${path} API refuses a request with no session`, async ({ request }) => {
      const response = await request.get(`/api/mission-control/${path}`)

      expect([401, 429, 503]).toContain(response.status())
      expect(response.headers()['cache-control'] ?? '').toContain('no-store')
    })
  }

  test('the Client Desk leads inbox refuses a request with no key', async ({ request }) => {
    const response = await request.post('/api/client-desk/leads', { data: { name: 'Test' } })

    expect([401, 429]).toContain(response.status())
  })
})

test.describe('signed in', () => {
  const email = process.env.E2E_EMAIL
  const password = process.env.E2E_PASSWORD

  test.skip(!email || !password, 'Set E2E_EMAIL and E2E_PASSWORD to run the signed-in check.')

  test('the owner reaches Mission Control and sees the agent roster', async ({ page }) => {
    await page.goto('/login')
    await page.locator('input[type="email"]').fill(email ?? '')
    await page.locator('input[type="password"]').fill(password ?? '')
    await page.locator('button[type="submit"]').click()
    await page.waitForURL(url => !url.pathname.endsWith('/login'))
    await page.goto('/dashboards/mission-control')
    await expect(page.getByText('Mission Control').first()).toBeVisible()
    await expect(page.getByText(/Nash/).first()).toBeVisible({ timeout: 20_000 })
  })
})
