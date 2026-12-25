/**
 * Captures high-resolution 16:10 WebP previews of the Brightfold Solar agent dashboard.
 *
 * Run against a running production server (`pnpm build && pnpm exec next start -p 3199`):
 *
 *   node scripts/capture-agent-dashboard-previews.mjs [origin] [outDir]
 *
 * Defaults to http://localhost:3199 and public/images/agent-dashboard.
 * Reduced motion is enabled so charts, rings, and cards capture in their finished state.
 */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { chromium } from '@playwright/test'
import sharp from 'sharp'

const [origin = 'http://localhost:3199', outDir = 'public/images/agent-dashboard'] = process.argv.slice(2)

const VIEWPORT = { width: 1440, height: 900 }
const OUT_WIDTH = 1600
const OUT_HEIGHT = 1000

const SHOTS = [
  { file: 'home.webp', hash: 'home' },
  { file: 'workflows.webp', hash: 'flows' },
  { file: 'canvas.webp', hash: 'task:sales-dana', prepare: prepareDanaPriceCatch },
  { file: 'kanban.webp', hash: 'kanban' },
  { file: 'conversations.webp', hash: 'chat' },
  { file: 'analytics.webp', hash: 'numbers' }
]

async function prepareDanaPriceCatch(page) {
  // Pause auto-play if it started, then step to Step 5 of 9 where Price check catches $8,200 vs $9,800.
  const pauseBtn = page.getByRole('button', { name: /^Pause$/i })

  if (await pauseBtn.isVisible().catch(() => false)) {
    await pauseBtn.click()
    await page.waitForTimeout(150)
  }

  for (let i = 0; i < 8; i += 1) {
    const text = await page.locator('#bfs-main-content').textContent()

    if (text && /Step 5 of 9/i.test(text)) break

    const nextBtn = page.getByRole('button', { name: /^Next step$/i })

    if (!(await nextBtn.isEnabled().catch(() => false))) break
    await nextBtn.click()
    await page.waitForTimeout(180)
  }

  await page.waitForTimeout(300)
}

await mkdir(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: 2,
  reducedMotion: 'reduce'
})

const page = await context.newPage()

try {
  for (const shot of SHOTS) {
    await page.goto(`${origin}/agent-demo#${shot.hash}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(450)

    if (shot.prepare) {
      await shot.prepare(page)
    }

    // Remove the site's custom cursor ring so previews stay spotless.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('[data-custom-cursor], .cursor-root')) {
        el.remove()
      }
    })

    const buffer = await page.screenshot({ animations: 'disabled' })
    const outPath = join(outDir, shot.file)

    const saved = await sharp(buffer)
      .resize({ width: OUT_WIDTH, height: OUT_HEIGHT, fit: 'cover', position: 'top' })
      .webp({ quality: 84, effort: 5 })
      .toFile(outPath)

    console.log(shot.file, `${saved.width}x${saved.height}`, `${Math.round(saved.size / 1024)} KB`)
  }
} finally {
  await browser.close()
}
