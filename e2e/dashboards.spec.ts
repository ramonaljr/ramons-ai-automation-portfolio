import { expect, test } from '@playwright/test'

// Signed-out checks run anywhere. The signed-in check runs only when E2E_EMAIL and E2E_PASSWORD are set for a
// test owner account; keep them in the shell or CI secrets, never in the repository.

const MC_GET_ROUTES = [
  'access',
  'actions',
  'agents',
  'agents/capital',
  'agents/workers',
  'always-on',
  'capabilities',
  'consults',
  'governance',
  'hub',
  'hub/stream',
  'inbox',
  'intake-keys',
  'library',
  'live',
  'memories',
  'memory-layers',
  'missions',
  'n8n',
  'operations',
  'outbox',
  'overview',
  'performance',
  'roles',
  'routing',
  'runs',
  'runtime',
  'subscriptions',
  'timers',
  'tool-calls',
  'tools',
  'waiting'
] as const

const MC_POST_ROUTES = [
  'actions',
  'actions/authorize',
  'agents/review',
  'events',
  'governance/kill-switch',
  'inbox',
  'missions',
  'missions/retry',
  'operations',
  'outbox/dispatch',
  'runtime',
  'subscriptions',
  'tools'
] as const

const MC_VIEWS = [
  'home',
  'pipeline',
  'agents',
  'conversations',
  'workflows',
  'tasks',
  'knowledge',
  'prompts',
  'integrations',
  'automations',
  'analytics',
  'notifications',
  'audit',
  'settings'
] as const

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

  for (const path of MC_GET_ROUTES) {
    test(`the Mission Control GET ${path} API refuses a request with no session`, async ({ request }) => {
      const response = await request.get(`/api/mission-control/${path}`)

      expect([401, 429, 503]).toContain(response.status())
      expect(response.headers()['cache-control'] ?? '').toContain('no-store')
    })
  }

  for (const path of MC_POST_ROUTES) {
    test(`the Mission Control POST ${path} API refuses an unauthenticated request`, async ({ request }) => {
      const response = await request.post(`/api/mission-control/${path}`, { data: {} })

      expect([400, 401, 403, 429, 503]).toContain(response.status())
      expect(response.headers()['cache-control'] ?? '').toContain('no-store')
    })
  }

  for (const path of ['', '/lead-states']) {
    test(`the Client Desk GET ${path || '/'} API refuses a request with no session`, async ({ request }) => {
      const response = await request.get(`/api/client-desk${path}`)

      expect([401, 429, 503]).toContain(response.status())
      expect(response.headers()['cache-control'] ?? '').toContain('no-store')
    })
  }

  test('the Client Desk leads inbox refuses a request with no key', async ({ request }) => {
    const response = await request.post('/api/client-desk/leads', { data: { name: 'Test' } })

    expect([401, 429, 503]).toContain(response.status())
  })

  test('the Client Desk ingest-key endpoint refuses a request with no session', async ({ request }) => {
    const response = await request.post('/api/client-desk/ingest-key', { data: {} })

    expect([401, 429, 503]).toContain(response.status())
    expect(response.headers()['cache-control'] ?? '').toContain('no-store')
  })
})

test.describe('signed in', () => {
  const email = process.env.E2E_EMAIL
  const password = process.env.E2E_PASSWORD

  test.skip(!email || !password, 'Set E2E_EMAIL and E2E_PASSWORD to run the signed-in check.')

  test('the owner reaches Mission Control and traverses all 14 views without crashes', async ({ page }) => {
    const pageErrors: string[] = []

    page.on('pageerror', err => pageErrors.push(err.message))

    await page.goto('/login')
    await page.locator('input[type="email"]').fill(email ?? '')
    await page.locator('input[type="password"]').fill(password ?? '')
    await page.locator('button[type="submit"]').click()
    await page.waitForURL(url => !url.pathname.endsWith('/login'))
    await page.goto('/dashboards/mission-control')
    await expect(page.getByText('Mission Control').first()).toBeVisible()
    await expect(page.getByText(/Nash/).first()).toBeVisible({ timeout: 20_000 })

    for (const view of MC_VIEWS) {
      await page.goto(`/dashboards/mission-control#${view}`)
      await page.waitForFunction(expected => window.location.hash === `#${expected}` || expected === 'home', view)
      await expect(page.locator('.mc.mc-v2')).toBeVisible()
      await expect(page.getByText(/Something went wrong|Unhandled Runtime Error/i)).toHaveCount(0)
    }

    expect(pageErrors).toEqual([])
  })
})
