/**
 * Records the clips the sample-website cards play on hover: each live demo,
 * scrolled top to bottom with its own animations running.
 *
 *   node scripts/record-demo-scrolls.mjs [outDir] [id ...]
 *
 * Needs ffmpeg and Chrome. Phones use the tall pictures from
 * scripts/capture-demo-scrolls.mjs instead; retake both when a demo changes.
 */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from '@playwright/test'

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
const WIDE = { solar: 960 }

/** Page pixels a second, held between a floor and a ceiling so no clip drags. */
const PACE = 850
const SHORTEST = 11
const LONGEST = 20

const [outDir = 'public/images/demos/clips', ...only] = process.argv.slice(2)
const queue = only.length ? [...only] : [...DEMOS]

await mkdir(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })

async function record(id) {
  const context = await browser.newContext({ viewport: VIEW })
  const page = await context.newPage()
  const work = await mkdtemp(join(tmpdir(), `demo-${id}-`))

  await page.goto(`${ORIGIN}/${id}-demo`, { waitUntil: 'load' })

  // Fetch the lazy images without scrolling, which would spend the entrances.
  await page.evaluate(() => document.querySelectorAll('img[loading=lazy]').forEach(img => (img.loading = 'eager')))
  await page.waitForTimeout(4000)

  // The demo switcher floats over the foot of the screen; it is not part of the design.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) {
      const box = el.getBoundingClientRect()

      if (getComputedStyle(el).position === 'fixed' && box.height < 200 && box.top > innerHeight * 0.6) {
        el.style.setProperty('visibility', 'hidden', 'important')
      }
    }
  })

  const cdp = await context.newCDPSession(page)
  const frames = []
  const writes = []

  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(work, `${String(frames.length).padStart(5, '0')}.jpg`)

    frames.push({ file, at: metadata.timestamp })
    writes.push(writeFile(file, Buffer.from(data, 'base64')))
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })

  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: VIEW.width, maxHeight: VIEW.height })

  const seconds = await page.evaluate(
    async ({ pace, shortest, longest }) => {
      const pause = ms => new Promise(done => setTimeout(done, ms))
      const distance = document.documentElement.scrollHeight - innerHeight
      const length = Math.min(longest, Math.max(shortest, distance / pace))

      await pause(500)
      await new Promise(done => {
        const start = performance.now()

        const step = now => {
          const t = Math.min(1, (now - start) / (length * 1000))

          // Steady, with a soft start and stop.
          const ramp = 0.06
          const eased =
            t < ramp ? (t * t) / (2 * ramp) : t > 1 - ramp ? 1 - ramp - ((1 - t) * (1 - t)) / (2 * ramp) : t - ramp / 2

          window.scrollTo({ top: (eased / (1 - ramp)) * distance, behavior: 'instant' })

          if (t < 1) requestAnimationFrame(step)
          else done()
        }

        requestAnimationFrame(step)
      })
      await pause(900)

      return length
    },
    { pace: PACE, shortest: SHORTEST, longest: LONGEST }
  )

  await cdp.send('Page.stopScreencast')
  await context.close()
  await Promise.all(writes)

  // Frames arrive unevenly, so each is held for as long as it was on screen.
  const list = frames.flatMap(({ file, at }, i) => [
    `file '${file}'`,
    `duration ${Math.max(0.001, (frames[i + 1]?.at ?? at + 0.04) - at).toFixed(4)}`
  ])

  await writeFile(join(work, 'frames.txt'), list.join('\n'))

  const width = WIDE[id] ?? OUT_WIDTH
  const out = join(outDir, `${id}.mp4`)

  const made = spawnSync(
    'ffmpeg',
    [
      ...['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(work, 'frames.txt')],
      ...['-vf', `fps=30,scale=${width}:-2:flags=lanczos,format=yuv420p`],
      ...['-c:v', 'libx264', '-preset', 'slow', '-crf', '32', '-movflags', '+faststart', '-an', out]
    ],
    { encoding: 'utf8' }
  )

  if (made.status !== 0) throw new Error(`${id}: ${made.stderr}`)

  await rm(work, { recursive: true })
  console.log(
    id,
    `${seconds.toFixed(1)}s`,
    `${Math.round(frames.length / (seconds + 1.4))} fps`,
    `${Math.round((await stat(out)).size / 1024)} KB`
  )
}

// Two at a time: more than that and the recordings start to stutter.
await Promise.all(
  Array.from({ length: 2 }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await record(id)
  })
)

await browser.close()
