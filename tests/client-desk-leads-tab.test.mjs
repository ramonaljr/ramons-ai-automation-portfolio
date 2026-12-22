import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const desk = readFileSync(new URL('../public/dashboard/index.html', import.meta.url), 'utf8')
const embed = readFileSync(new URL('../src/app/(dashboard)/dashboards/pipeline/desk-embed.ts', import.meta.url), 'utf8')
const pipeline = readFileSync(new URL('../src/app/(dashboard)/dashboards/pipeline/client-pipeline.tsx', import.meta.url), 'utf8')
const home = readFileSync(new URL('../src/lib/dashboard-home.ts', import.meta.url), 'utf8')

test('Leads is an in-page tab of Client Desk with native #leads routing', () => {
  assert.match(desk, /<a href="#leads" id="nav-leads" data-tab="leads"/)
  assert.doesNotMatch(desk, /href="\/dashboards\/pipeline"/)
  assert.match(desk, /<div id="leads-pane"/)
  assert.match(desk, /html\.leads-on #leads-pane/)

  // The old MutationObserver / RV_LEADS shim was replaced by native #leads routing inside the sealed app.
  assert.doesNotMatch(desk, /MutationObserver/)
  assert.doesNotMatch(desk, /stopImmediatePropagation/)
  assert.doesNotMatch(desk, /RV_LEADS/)
})

test('the frame only talks to its own site and refreshes engagements on promotion', () => {
  assert.match(desk, /event\.origin !== location\.origin/)
  assert.match(desk, /rv-desk-refresh-engagements/)
  assert.match(pipeline, /rv-desk-refresh-engagements/)
  assert.match(embed, /event\.origin !== window\.location\.origin/)
  assert.match(embed, /postMessage\(\{ type: 'cd:leads-ready' \}, window\.location\.origin\)/)
})

test('opened on its own, Leads goes to its tab in the desk', () => {
  assert.match(embed, /DESK_LEADS_URL = '\/dashboard#leads'/)
  assert.match(home, /pipeline: '\/dashboard#leads'/)
})
