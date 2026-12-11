import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const desk = readFileSync(new URL('../public/dashboard/index.html', import.meta.url), 'utf8')
const embed = readFileSync(new URL('../src/app/(dashboard)/dashboards/pipeline/desk-embed.ts', import.meta.url), 'utf8')
const home = readFileSync(new URL('../src/lib/dashboard-home.ts', import.meta.url), 'utf8')

test('Leads is an in-page tab of Client Desk, not a separate page', () => {
  assert.match(desk, /<a href="#leads" id="nav-leads"/)
  assert.doesNotMatch(desk, /href="\/dashboards\/pipeline"/)
  assert.match(desk, /<div id="leads-pane"/)
  assert.match(desk, /SRC = "\/dashboards\/pipeline\?embed=1"/)
  // The Leads handler runs before the sealed desk app's router and keeps #leads from it.
  assert.match(desk, /e\.stopImmediatePropagation\(\); enter\(\);/)
  assert.match(desk, /window\.RV_LEADS\.booted\(\)/)
})

test('the frame only talks to its own site', () => {
  assert.match(desk, /e\.origin !== location\.origin/)
  assert.match(desk, /postMessage\(msg, location\.origin\)/)
  assert.match(embed, /event\.origin !== window\.location\.origin/)
  assert.match(embed, /postMessage\(\{ type: 'cd:leads-ready' \}, window\.location\.origin\)/)
})

test('opened on its own, Leads goes to its tab in the desk', () => {
  assert.match(embed, /DESK_LEADS_URL = '\/dashboard#leads'/)
  assert.match(home, /pipeline: '\/dashboard#leads'/)
})
