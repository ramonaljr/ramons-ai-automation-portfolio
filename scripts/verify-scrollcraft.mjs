/**
 * Scrollcraft mechanical + visual verification harness for Ramon's portfolio.
 *
 * Uses Playwright Core + installed Chrome (with native pointer lock/capture
 * disabled per approved-collection.md §7) to capture contact sheets and run
 * automated assertions across:
 *   1. Desktop homepage (1440x900): hero multi-plane depth, Story peak zero-blink
 *      & state advance, Before/After wipe & Call Brief seeding, Selected Work
 *      lateral pan rail + Grid toggle + bookmark, unpinned Process sheet,
 *      SavingsCalculator -> Contact Call Brief summary + .md download + mailto.
 *   2. Mobile (390x844) & compact phone (360x640): contact sheets + overflow.
 *   3. Reduced motion: contact sheet, stacked Story, unclipped Before/After,
 *      zero scrub video fetch on case study page.
 *   4. Case Study Scroll-Scrub (/case-study/ai-invoice-processing-approval and
 *      /case-study/solar-lead-scoring-follow-up): Blob video painted, playhead
 *      advances across entry/pin/exit (zero frozen clip), RUN_LOGS active step
 *      advances, Live film / Workflow toggles work.
 *
 * Output: scrollcraft/builds/ramon-portfolio/lab/*.png
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright-core'

const BASE_URL = process.env.SCROLLCRAFT_URL ?? 'http://127.0.0.1:3100'
const OUT_DIR = path.resolve('scrollcraft/builds/ramon-portfolio/lab')

const CHROME =
  process.env.SCROLLCRAFT_CHROME ||
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p =>
    existsSync(p)
  )

mkdirSync(OUT_DIR, { recursive: true })

async function installSafeGuards(page) {
  await page.addInitScript(() => {
    try {
      Element.prototype.requestPointerLock = () => Promise.resolve()
      Element.prototype.setPointerCapture = () => {}
      Element.prototype.releasePointerCapture = () => {}
    } catch {}
  })
}

async function seedIntroSeen(page) {
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem('rv-intro-seen', '1')
    } catch {}
  })
}

async function waitFrames(page, count = 6) {
  await page.evaluate(
    n =>
      new Promise(resolve => {
        let i = 0

        const step = () => {
          if (++i >= n) resolve()
          else requestAnimationFrame(step)
        }

        requestAnimationFrame(step)
      }),
    count
  )
}

async function makeContactSheet(browser, frames, outFile, cols = 3) {
  if (!frames.length) return
  const cellW = 480
  const cellH = Math.round((frames[0].height / frames[0].width) * cellW)
  const rows = Math.ceil(frames.length / cols)
  const page = await browser.newPage({ viewport: { width: cols * cellW, height: rows * (cellH + 28) } })

  const html = `
    <!doctype html>
    <html>
      <head>
        <style>
          body { margin: 0; background: #141416; color: #f4f4f5; font-family: ui-monospace, monospace; }
          .grid { display: grid; grid-template-columns: repeat(${cols}, ${cellW}px); }
          figure { margin: 0; border: 1px solid #2b2b30; }
          img { display: block; width: ${cellW}px; height: ${cellH}px; object-fit: cover; }
          figcaption { font-size: 11px; padding: 6px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        </style>
      </head>
      <body>
        <div class="grid">
          ${frames
            .map(
              f =>
                `<figure><img src="data:image/png;base64,${f.buf.toString('base64')}"><figcaption>${f.label}</figcaption></figure>`
            )
            .join('')}
        </div>
      </body>
    </html>
  `

  await page.setContent(html)
  await page.screenshot({ path: outFile, fullPage: true })
  await page.close()
}

async function capture(page, label, width, height) {
  const buf = await page.screenshot({ type: 'png' })

  return { label, buf, width, height }
}

const results = { checks: [], errors: [], failedRequests: [] }

const record = (name, ok, detail) => {
  results.checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(CHROME ? { executablePath: CHROME } : {})
  })

  try {
    // ── 0. Fresh-visit IntroAnimation handover ──────────────────────────────
    const fCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const fPage = await fCtx.newPage()

    await installSafeGuards(fPage)
    fPage.on('pageerror', err => results.errors.push(`fresh pageerror: ${err.message}`))
    await fPage.goto(BASE_URL, { waitUntil: 'networkidle' })
    await fPage.waitForTimeout(3600)

    const introState = await fPage.evaluate(() => {
      const overlay = document.querySelector('.intro-overlay')
      const title = document.querySelector('[data-hero="title"]')

      return {
        overlayGone: !overlay,
        carried: title?.getAttribute('data-carried') ?? '',
        opacity: title ? Number(getComputedStyle(title).opacity) : 0
      }
    })

    record(
      'Fresh-visit IntroAnimation hands over cleanly to hero',
      introState.overlayGone && introState.opacity >= 0.95,
      JSON.stringify(introState)
    )
    await fCtx.close()

    // ── 1. Desktop Homepage (1440x900) ──────────────────────────────────────
    const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
    const dPage = await dCtx.newPage()

    await installSafeGuards(dPage)
    await seedIntroSeen(dPage)
    dPage.on('pageerror', err => results.errors.push(`desktop pageerror: ${err.message}`))
    dPage.on('console', msg => {
      const text = msg.text()

      if (msg.type() === 'error' && !text.includes('/_vercel/')) results.errors.push(`desktop console: ${text}`)
    })
    dPage.on('requestfailed', req => {
      const url = req.url()

      if (url.startsWith(BASE_URL) && !url.includes('/_vercel/') && req.failure()?.errorText !== 'net::ERR_ABORTED') {
        results.failedRequests.push(`desktop ${req.failure()?.errorText}: ${url}`)
      }
    })

    await dPage.goto(BASE_URL, { waitUntil: 'networkidle' })
    await waitFrames(dPage, 12)
    await dPage.waitForTimeout(900)

    const dFrames = []

    dFrames.push(await capture(dPage, 'Hero open (0px)', 1440, 900))

    // Hero headline contrast check against composited ground (sibling pixels).
    const contrast = await dPage.evaluate(() => {
      const title = document.querySelector('[data-hero="title"]')
      const cta = document.querySelector('.hero-autumn a[href="#contact"]')

      const parseRgb = str => {
        const canvas = document.createElement('canvas')

        canvas.width = 1
        canvas.height = 1
        const ctx = canvas.getContext('2d')

        ctx.fillStyle = '#000'
        ctx.fillStyle = str
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data

        return [r, g, b]
      }

      const relLum = ([r, g, b]) => {
        const c = [r, g, b].map(v => {
          const s = v / 255

          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
        })

        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
      }

      const ratio = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)

      const titleInk = title ? relLum(parseRgb(getComputedStyle(title).color)) : 0
      const pageBg = relLum(parseRgb(getComputedStyle(document.body).backgroundColor))
      const ctaFg = cta ? relLum(parseRgb(getComputedStyle(cta).color)) : 1
      const ctaBg = cta ? relLum(parseRgb(getComputedStyle(cta).backgroundColor)) : 0

      return {
        headlineVsGround: Number(ratio(titleInk, pageBg).toFixed(2)),
        ctaContrast: Number(ratio(ctaFg, ctaBg).toFixed(2))
      }
    })

    record(
      'Hero headline & CTA meet contrast floors',
      contrast.headlineVsGround >= 3 && contrast.ctaContrast >= 4.5,
      JSON.stringify(contrast)
    )

    // Hero pointer shift check
    const readTransforms = () =>
      dPage.evaluate(() => {
        const get = sel => {
          const el = document.querySelector(sel)

          return el ? getComputedStyle(el).transform : 'none'
        }

        return {
          far: get('[data-hero-plane="far"]'),
          farPtr: get('.hero-backdrop-depth'),
          subject: get('[data-hero-plane="subject"]'),
          subjectPtr: get('.hero-portrait-parallax'),
          fg: get('[data-hero-plane="foreground"]'),
          fgPtr: get('.hero-foreground-parallax')
        }
      })

    const t0 = await readTransforms()

    await dPage.mouse.move(1100, 260)
    await dPage.waitForTimeout(450)
    const tPtr = await readTransforms()

    record(
      'Hero pointer parallax active',
      t0.subjectPtr !== tPtr.subjectPtr && t0.fgPtr !== tPtr.fgPtr,
      `subject=${tPtr.subjectPtr} fg=${tPtr.fgPtr}`
    )

    // Hero scroll depth separation check
    await dPage.evaluate(() => window.scrollTo({ top: 360, behavior: 'instant' }))
    await waitFrames(dPage, 8)
    await dPage.waitForTimeout(200)
    const tScroll = await readTransforms()

    record(
      'Hero multi-plane scroll depth distinct',
      t0.far !== tScroll.far && t0.subject !== tScroll.subject && t0.fg !== tScroll.fg && tScroll.subject !== tScroll.fg,
      `far=${tScroll.far} subject=${tScroll.subject} fg=${tScroll.fg}`
    )
    dFrames.push(await capture(dPage, 'Hero mid-scroll (360px)', 1440, 900))

    // Story peak 6-point check
    const storyInfo = await dPage.evaluate(() => {
      const track = document.querySelector('.story-track')

      if (!track) return null
      const r = track.getBoundingClientRect()

      return { top: r.top + window.scrollY, height: r.height }
    })

    const storyStates = []

    if (storyInfo) {
      for (const frac of [0.05, 0.25, 0.31, 0.5, 0.66, 0.92]) {
        const y = storyInfo.top + (storyInfo.height - 900) * frac

        await dPage.evaluate(pos => window.scrollTo({ top: pos, behavior: 'instant' }), y)
        await dPage.waitForTimeout(650)

        const state = await dPage.evaluate(() => {
          const st = document.querySelector('.story-stage')
          const copies = [...document.querySelectorAll('.story-copy')].map(el => Number(getComputedStyle(el).opacity))

          return {
            sig: st?.getAttribute('data-sc-verify-state') ?? '',
            maxCopyOp: Math.max(0, ...copies)
          }
        })

        storyStates.push({ frac, ...state })

        if ([0.05, 0.31, 0.5, 0.92].includes(frac)) {
          dFrames.push(await capture(dPage, `Story p=${frac} (${state.sig})`, 1440, 900))
        }
      }

      const uniqueSigs = new Set(storyStates.map(s => s.sig)).size
      const noBlink = storyStates.every(s => s.maxCopyOp > 0.25)

      record('Story peak advances with zero blank handoff', uniqueSigs >= 4 && noBlink, JSON.stringify(storyStates))
    } else {
      record('Story track present', false, 'missing .story-track')
    }

    // Before/After wipe & Call Brief seed
    await dPage.locator('#before-after').scrollIntoViewIfNeeded()
    await dPage.waitForTimeout(400)
    await dPage.getByRole('tab', { name: 'Customer support' }).click()
    await dPage.waitForTimeout(500)
    dFrames.push(await capture(dPage, 'Before/After (Customer support)', 1440, 900))
    const baDockText = await dPage.locator('.brief-pill').textContent().catch(() => null)

    record('Before/After seeds Call Brief dock', Boolean(baDockText?.includes('1')), `pill=${baDockText}`)

    // Selected Work lateral pan rail check
    const panMetrics = await dPage.evaluate(async () => {
      const track = document.querySelector('.wk-pan-track')
      const stage = document.querySelector('.wk-pan-stage')
      const rail = document.querySelector('.wk-pan-rail')

      if (!track || !stage || !rail) return null
      const top = track.getBoundingClientRect().top + window.scrollY
      const overflow = rail.scrollWidth - stage.clientWidth

      return { top, height: track.offsetHeight, overflow }
    })

    if (panMetrics && panMetrics.overflow > 48) {
      await dPage.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), panMetrics.top + 20)
      await dPage.waitForTimeout(300)
      const xStart = await dPage.evaluate(() => getComputedStyle(document.querySelector('.wk-pan-rail')).transform)


      // Bookmark the first visible system while it sits on screen at start of rail.
      await dPage.locator('.wk-pan-rail .brief-save-btn').first().click()
      await dPage.waitForTimeout(200)
      dFrames.push(await capture(dPage, 'Work rail start', 1440, 900))

      await dPage.evaluate(
        y => window.scrollTo({ top: y, behavior: 'instant' }),
        panMetrics.top + (panMetrics.height - 900) * 0.55
      )
      await dPage.waitForTimeout(350)
      const xMid = await dPage.evaluate(() => getComputedStyle(document.querySelector('.wk-pan-rail')).transform)

      dFrames.push(await capture(dPage, 'Work rail mid-pan', 1440, 900))

      record('Selected Work lateral pan rail travels', xStart !== xMid, `overflow=${panMetrics.overflow}px`)

      // Toggle to Grid and verify
      await dPage.getByRole('button', { name: /Grid/i }).click()
      await dPage.waitForTimeout(300)
      const gridVisible = await dPage.locator('.wk-gallery').isVisible()

      record('Selected Work Grid toggle works', gridVisible, `gridVisible=${gridVisible}`)
    } else {
      record('Selected Work lateral pan rail active', false, JSON.stringify(panMetrics))
    }

    // Unpinned Process sheet click-through
    await dPage.locator('#process').scrollIntoViewIfNeeded()
    await dPage.waitForTimeout(300)
    await dPage.getByRole('button', { name: /03 Solution design/i }).click()
    await dPage.waitForTimeout(350)
    const procHeight = await dPage.evaluate(() => document.querySelector('.proc-sheet')?.getBoundingClientRect().height ?? 0)

    record('Process sheet is unpinned & interactive', procHeight > 0 && procHeight < 1200, `height=${Math.round(procHeight)}px`)
    dFrames.push(await capture(dPage, 'Process unpinned (step 03)', 1440, 900))

    // Savings Calculator -> Call Brief
    await dPage.locator('#savings').scrollIntoViewIfNeeded()
    await dPage.waitForTimeout(300)
    await dPage.locator('#calc-hours').fill('12')
    await dPage.locator('#calc-hours').dispatchEvent('input')
    await dPage.waitForTimeout(200)

    // Contact resolved Call Brief + download check + dock hidden check
    await dPage.locator('#contact').scrollIntoViewIfNeeded()
    await dPage.waitForTimeout(600)
    const summaryVisible = await dPage.locator('.brief-summary').isVisible()
    const mailHref = await dPage.locator('.contact-next-link').getAttribute('href')
    const dockHidden = await dPage.locator('.brief-dock').getAttribute('data-hidden')

    const [download] = await Promise.all([
      dPage.waitForEvent('download'),
      dPage.getByRole('button', { name: /Download brief/i }).click()
    ])

    const dlName = download.suggestedFilename()

    record(
      'Contact Call Brief resolves + mailto + download + dock hides',
      summaryVisible && Boolean(mailHref?.includes('Automation+call+brief')) && dlName === 'automation-call-brief.md' && dockHidden === 'true',
      `summary=${summaryVisible} dl=${dlName} dockHidden=${dockHidden}`
    )
    dFrames.push(await capture(dPage, 'Contact resolved Call Brief', 1440, 900))

    await makeContactSheet(browser, dFrames, path.join(OUT_DIR, 'home-desktop-sheet.png'), 3)
    await dCtx.close()

    // ── 2. Mobile (390x844) & Compact (360x640) ─────────────────────────────
    for (const [label, w, h, file] of [
      ['mobile', 390, 844, 'home-mobile-sheet.png'],
      ['compact', 360, 640, 'home-compact-sheet.png']
    ]) {
      const mCtx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true })
      const mPage = await mCtx.newPage()

      await installSafeGuards(mPage)
      await seedIntroSeen(mPage)
      mPage.on('pageerror', err => results.errors.push(`${label} pageerror: ${err.message}`))

      await mPage.goto(BASE_URL, { waitUntil: 'networkidle' })
      await waitFrames(mPage, 10)
      const overflow = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

      record(`${label} (${w}x${h}) no horizontal overflow`, overflow <= 1, `overflow=${overflow}px`)

      const mFrames = [await capture(mPage, `${label} Hero (0px)`, w, h)]

      await mPage.evaluate(() => window.scrollTo({ top: 320, behavior: 'instant' }))
      await waitFrames(mPage, 6)
      mFrames.push(await capture(mPage, `${label} Hero scrolled`, w, h))
      await mPage.locator('#story').scrollIntoViewIfNeeded()
      await waitFrames(mPage, 6)
      mFrames.push(await capture(mPage, `${label} Story stacked`, w, h))
      await mPage.locator('#before-after').scrollIntoViewIfNeeded()
      await waitFrames(mPage, 6)
      mFrames.push(await capture(mPage, `${label} Before/After`, w, h))
      await mPage.locator('#portfolio').scrollIntoViewIfNeeded()
      await waitFrames(mPage, 6)
      mFrames.push(await capture(mPage, `${label} Work grid`, w, h))
      await mPage.locator('#contact').scrollIntoViewIfNeeded()
      await waitFrames(mPage, 6)
      mFrames.push(await capture(mPage, `${label} Contact`, w, h))

      await makeContactSheet(browser, mFrames, path.join(OUT_DIR, file), 3)
      await mCtx.close()
    }

    // ── 3. Reduced Motion ───────────────────────────────────────────────────
    const rCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    const rPage = await rCtx.newPage()

    await installSafeGuards(rPage)
    await seedIntroSeen(rPage)
    await rPage.goto(BASE_URL, { waitUntil: 'networkidle' })
    await waitFrames(rPage, 8)

    const rState = await rPage.evaluate(() => ({
      storyStacked: getComputedStyle(document.querySelector('.story-stacked')).display,
      storyTrack: getComputedStyle(document.querySelector('.story-track')).display,
      workGrid: Boolean(document.querySelector('.wk-gallery'))
    }))

    record(
      'Reduced motion disables sticky tracks & renders fallbacks',
      rState.storyStacked !== 'none' && rState.storyTrack === 'none' && rState.workGrid,
      JSON.stringify(rState)
    )
    const rFrames = [await capture(rPage, 'Reduced Hero', 1440, 900)]

    await rPage.locator('#story').scrollIntoViewIfNeeded()
    rFrames.push(await capture(rPage, 'Reduced Story stacked', 1440, 900))
    await rPage.locator('#portfolio').scrollIntoViewIfNeeded()
    rFrames.push(await capture(rPage, 'Reduced Work grid', 1440, 900))
    await makeContactSheet(browser, rFrames, path.join(OUT_DIR, 'home-reduced-sheet.png'), 3)

    // Verify reduced motion skips scrub video fetch on case study page
    let scrubRequested = false

    rPage.on('request', req => {
      if (req.url().includes('/films/scrub/')) scrubRequested = true
    })
    await rPage.goto(`${BASE_URL}/case-study/ai-invoice-processing-approval`, { waitUntil: 'networkidle' })
    await rPage.waitForTimeout(500)
    record('Reduced motion skips scrub MP4 fetch', !scrubRequested, `scrubRequested=${scrubRequested}`)
    await rCtx.close()

    // ── 4. Case Study Dense-GOP Scroll Scrub ────────────────────────────────
    const cCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const cPage = await cCtx.newPage()

    await installSafeGuards(cPage)
    cPage.on('pageerror', err => results.errors.push(`case-study pageerror: ${err.message}`))
    cPage.on('requestfailed', req => {
      const url = req.url()

      if (url.startsWith(BASE_URL) && !url.includes('/_vercel/') && req.failure()?.errorText !== 'net::ERR_ABORTED') {
        results.failedRequests.push(`cs ${req.failure()?.errorText}: ${url}`)
      }
    })

    const cFrames = []

    for (const slug of ['ai-invoice-processing-approval', 'solar-lead-scoring-follow-up']) {
      await cPage.goto(`${BASE_URL}/case-study/${slug}`, { waitUntil: 'networkidle' })
      await cPage.waitForTimeout(1800)

      const track = await cPage.evaluate(() => {
        const el = document.querySelector('.cs-scrub-track')

        if (!el) return null
        const r = el.getBoundingClientRect()

        return { top: r.top + window.scrollY, height: r.height }
      })

      if (!track) {
        record(`Case study scrub mounted (${slug})`, false, 'missing .cs-scrub-track')
        continue
      }

      const samples = []

      for (const frac of [0.05, 0.35, 0.65, 0.95]) {
        const y = track.top + (track.height - 900) * frac

        await cPage.evaluate(pos => window.scrollTo({ top: pos, behavior: 'instant' }), y)
        await cPage.waitForTimeout(900)

        const snap = await cPage.evaluate(() => {
          const v = document.querySelector('.cs-scrub-video')
          const vp = document.querySelector('.cs-scrub-viewport')
          const st = document.querySelector('.cs-scrub-stage')

          return {
            time: Number((v?.currentTime ?? 0).toFixed(2)),
            painted: vp?.getAttribute('data-painted') === 'true',
            sig: st?.getAttribute('data-sc-verify-state') ?? ''
          }
        })

        samples.push(snap)

        if (slug === 'ai-invoice-processing-approval' || frac === 0.35 || frac === 0.95) {
          cFrames.push(await capture(cPage, `${slug} f=${frac} t=${snap.time}s`, 1440, 900))
        }
      }

      const times = samples.map(s => s.time)
      const advanced = Math.max(...times) - Math.min(...times) > 1.5
      const allPainted = samples.some(s => s.painted)

      record(`Case study scrub advances (${slug})`, advanced && allPainted, `times=${JSON.stringify(times)} painted=${allPainted}`)
    }

    // Verify Live film / Workflow toggles work
    const viewGroup = cPage.getByLabel('Choose walkthrough view')

    await viewGroup.getByRole('button', { name: 'Live film' }).click()
    await cPage.waitForTimeout(400)
    await viewGroup.getByRole('button', { name: 'Workflow' }).click()
    await cPage.waitForTimeout(400)
    const workflowVisible = await cPage.locator('.work-dialog-frame').isVisible()

    record('Case study Workflow toggle works', workflowVisible, `workflowVisible=${workflowVisible}`)

    await makeContactSheet(browser, cFrames, path.join(OUT_DIR, 'case-study-scrub-sheet.png'), 3)
    await cCtx.close()
  } finally {
    await browser.close()
  }

  record('Zero console/page errors', results.errors.length === 0, results.errors.join(' | '))
  record('Zero failed local requests', results.failedRequests.length === 0, results.failedRequests.join(' | '))

  writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(results, null, 2))

  const failed = results.checks.filter(c => !c.ok)

  console.log(`\nSummary: ${results.checks.length - failed.length}/${results.checks.length} passed`)
  if (failed.length) process.exitCode = 1
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
