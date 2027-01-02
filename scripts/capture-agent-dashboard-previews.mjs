/**
 * Captures high-resolution 16:10 WebP previews for all 3 multi-AI agent dashboards.
 *
 * Run against a running production server (`pnpm build && pnpm exec next start -p 3199`):
 *
 *   node scripts/capture-agent-dashboard-previews.mjs --demo=all
 *   node scripts/capture-agent-dashboard-previews.mjs --demo=agent
 *   node scripts/capture-agent-dashboard-previews.mjs --demo=accounting
 *   node scripts/capture-agent-dashboard-previews.mjs --demo=clinic
 *
 * Backward-compatible positional form is also supported:
 *   node scripts/capture-agent-dashboard-previews.mjs [origin] [outDir]
 */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { chromium } from '@playwright/test'
import sharp from 'sharp'

const VIEWPORT = { width: 1440, height: 900 }
const OUT_WIDTH = 1600
const OUT_HEIGHT = 1000

const DEMOS = {
  agent: {
    route: '/agent-demo',
    outDir: 'public/images/agent-dashboard',
    canvasHash: 'task:sales-dana',
    matchText: /\$8,200|sent back|send-back/i
  },
  accounting: {
    route: '/accounting-demo',
    outDir: 'public/images/accounting-dashboard',
    canvasHash: 'task:tax-marco',
    matchText: /69,000|EAR|sent back/i
  },
  clinic: {
    route: '/clinic-demo',
    outDir: 'public/images/clinic-dashboard',
    canvasHash: 'task:intake-camille',
    matchText: /amoxicillin|500\s*mg|sent back/i
  }
}

const args = process.argv.slice(2)
const demoFlag = args.find(arg => arg.startsWith('--demo='))
const originFlag = args.find(arg => arg.startsWith('--origin='))
const positional = args.filter(arg => !arg.startsWith('--'))

const origin = originFlag ? originFlag.slice('--origin='.length) : (positional[0] ?? 'http://localhost:3199')
const selectedKey = demoFlag ? demoFlag.slice('--demo='.length).toLowerCase() : (positional[1] ? 'agent' : 'all')

const targets =
  selectedKey === 'all'
    ? Object.entries(DEMOS)
    : DEMOS[selectedKey]
      ? [[selectedKey, positional[1] ? { ...DEMOS[selectedKey], outDir: positional[1] } : DEMOS[selectedKey]]]
      : (() => {
          throw new Error(`Unknown --demo value "${selectedKey}". Use agent, accounting, clinic, or all.`)
        })()

async function prepareSendBackStep(page, matchText) {
  const pauseBtn = page.getByRole('button', { name: /^Pause$/i })

  if (await pauseBtn.isVisible().catch(() => false)) {
    await pauseBtn.click()
    await page.waitForTimeout(150)
  }

  // Fit the whole workflow graph so the Sent back loop and checks aren't clipped.
  const fitBtn = page.getByRole('button', { name: /^Fit( view)?$/i })

  if (await fitBtn.isVisible().catch(() => false)) {
    await fitBtn.click()
    await page.waitForTimeout(150)
  }

  // Advance past Step 1 and check only the active step inspector panel (not the static SVG canvas label).
  for (let i = 0; i < 12; i += 1) {
    const nextBtn = page.getByRole('button', { name: /^Next step$/i })
    const inspector = page.locator('#bfs-main-content aside, [data-testid="step-inspector"]').last()
    const panelText = (await inspector.isVisible().catch(() => false))
      ? (await inspector.textContent()) ?? ''
      : (await page.locator('#bfs-main-content').textContent()) ?? ''

    if (i > 0 && /sent back|send-back|rejected/i.test(panelText) && matchText.test(panelText)) break
    if (!(await nextBtn.isEnabled().catch(() => false))) break
    await nextBtn.click()
    await page.waitForTimeout(200)
  }

  await page.waitForTimeout(300)
}

const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: 2,
  reducedMotion: 'reduce'
})

const page = await context.newPage()

try {
  for (const [key, cfg] of targets) {
    await mkdir(cfg.outDir, { recursive: true })
    console.log(`\nCapturing ${key} (${cfg.route}) -> ${cfg.outDir}`)

    const shots = [
      { file: 'home.webp', hash: 'home' },
      { file: 'workflows.webp', hash: 'flows' },
      { file: 'canvas.webp', hash: cfg.canvasHash, prepare: () => prepareSendBackStep(page, cfg.matchText) },
      { file: 'kanban.webp', hash: 'kanban' },
      { file: 'conversations.webp', hash: 'chat' },
      { file: 'analytics.webp', hash: 'numbers' }
    ]

    for (const shot of shots) {
      await page.goto(`${origin}${cfg.route}#${shot.hash}`, { waitUntil: 'networkidle' })
      await page.evaluate(async () => {
        if (document.fonts?.ready) await document.fonts.ready
      })
      await page.waitForTimeout(450)

      if (shot.prepare) {
        await shot.prepare()
      }

      // Remove the site's custom cursor ring so previews stay spotless.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('[data-custom-cursor], .cursor-root')) {
          el.remove()
        }
      })

      const buffer = await page.screenshot({ animations: 'disabled' })
      const outPath = join(cfg.outDir, shot.file)

      const saved = await sharp(buffer)
        .resize({ width: OUT_WIDTH, height: OUT_HEIGHT, fit: 'cover', position: 'top' })
        .webp({ quality: 84, effort: 5 })
        .toFile(outPath)

      console.log(`  ${shot.file}`, `${saved.width}x${saved.height}`, `${Math.round(saved.size / 1024)} KB`)
    }
  }
} finally {
  await browser.close()
}
