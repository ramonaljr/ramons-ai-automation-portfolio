/**
 * Takes the tall pictures the sample-website cards scroll through on hover.
 *
 *   node scripts/capture-demo-scrolls.mjs [outDir] [slug ...]
 *
 * Reads the live demos and writes one WebP per site. Run it again after a demo
 * changes. Reduced motion is on, so pages show their finished state instead of
 * being caught half-way through an entrance.
 */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { chromium } from '@playwright/test'
import sharp from 'sharp'

const ORIGIN = 'https://demos.ramonvallejera.com'

const DEMOS = [
  'solar',
  'accounting',
  'dental',
  'medspa',
  'salon',
  'retail',
  'cafe',
  'hotel',
  'real-estate',
  'restaurant'
]

const VIEW = { width: 1440, height: 900 }
const OUT_WIDTH = 800

// The lead card is about twice as wide as the rest.
const WIDE = { solar: 1100 }

// WebP cannot be taller than 16383px.
const MAX_HEIGHT = 16000

const [outDir = 'public/images/demos/scroll', ...only] = process.argv.slice(2)
const queue = only.length ? [...only] : [...DEMOS]

await mkdir(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })

async function capture(id) {
  const context = await browser.newContext({ viewport: VIEW, reducedMotion: 'reduce' })
  const page = await context.newPage()

  await page.goto(`${ORIGIN}/${id}-demo`, { waitUntil: 'load' })
  await page.waitForTimeout(1500)

  // Walk the page once so lazy images load and reveals fire.
  const walked = await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
      window.scrollTo({ top: y, behavior: 'instant' })
      await new Promise(done => setTimeout(done, 120))
    }

    window.scrollTo({ top: 0, behavior: 'instant' })

    return document.documentElement.scrollHeight
  })

  // The demo switcher floats over the foot of the screen; it is not part of the design.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) {
      const box = el.getBoundingClientRect()

      if (getComputedStyle(el).position === 'fixed' && box.top > innerHeight * 0.6) el.style.visibility = 'hidden'
    }
  })
  await page.waitForTimeout(1200)

  const shot = await page.screenshot({ fullPage: true, animations: 'disabled' })
  const file = join(outDir, `${id}.webp`)
  const resized = sharp(shot, { limitInputPixels: false }).resize({ width: WIDE[id] ?? OUT_WIDTH })
  const { data, info } = await resized.png().toBuffer({ resolveWithObject: true })

  const saved = await sharp(data)
    .extract({ left: 0, top: 0, width: info.width, height: Math.min(info.height, MAX_HEIGHT) })
    .webp({ quality: 62, effort: 5 })
    .toFile(file)

  console.log(id, `page ${walked}px`, `${saved.width}x${saved.height}`, `${Math.round(saved.size / 1024)} KB`)
  await context.close()
}

// Three at a time keeps the machine responsive.
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await capture(id)
  })
)

await browser.close()
