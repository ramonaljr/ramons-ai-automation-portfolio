import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const desk = readFileSync(new URL('../public/dashboard/index.html', import.meta.url), 'utf8')

const pipelinePage = readFileSync(
  new URL('../src/app/(dashboard)/dashboards/pipeline/page.tsx', import.meta.url),
  'utf8'
)

const pipelineRedirect = readFileSync(
  new URL('../src/app/(dashboard)/dashboards/pipeline/pipeline-redirect.tsx', import.meta.url),
  'utf8'
)

const home = readFileSync(new URL('../src/lib/dashboard-home.ts', import.meta.url), 'utf8')

test('Leads tab and iframe pane are removed from Client Desk', () => {
  assert.doesNotMatch(desk, /id="nav-leads"/)
  assert.doesNotMatch(desk, /id="leads-pane"/)
  assert.doesNotMatch(desk, /leads-on #leads-pane/)
  assert.doesNotMatch(desk, /href="\/dashboards\/pipeline"/)
  assert.doesNotMatch(desk, /rv-desk-refresh-engagements/)

  // Ensure legacy shim code stays out of the sealed Client Desk shell.
  assert.doesNotMatch(desk, /MutationObserver/)
  assert.doesNotMatch(desk, /stopImmediatePropagation/)
  assert.doesNotMatch(desk, /RV_LEADS/)
})

test('standalone /dashboards/pipeline redirects into Mission Control Pipeline', () => {
  assert.match(pipelinePage, /PipelineRedirect/)
  assert.match(pipelineRedirect, /\/dashboards\/mission-control#pipeline/)
  assert.match(pipelineRedirect, /window\.location\.replace\(target\)/)
  assert.match(home, /pipeline:\s*'\/dashboards\/mission-control#pipeline'/)
})
