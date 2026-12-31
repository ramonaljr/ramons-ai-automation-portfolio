import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('the Multi-AI tab states the number of pages the dashboards have', () => {
  const types = readFileSync('src/components/agent-dashboard/types.ts', 'utf8')
  const teaser = readFileSync('src/components/landing/agent-team/agent-dashboard-teaser.tsx', 'utf8')
  const views = types.match(/export type DashboardView =([^\n]*\n(?:\s+\|[^\n]*\n)+)/)[1].match(/'/g).length / 2

  assert.equal(Number(teaser.match(/const DASHBOARD_PAGES = (\d+)/)[1]), views)
})
