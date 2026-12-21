import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/lib/call-brief.ts', import.meta.url), 'utf8')

const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
})

const exports = {}

new Function('exports', 'require', outputText)(exports, require)

const {
  buildBriefMailto,
  buildCalendlyPrefillUrl,
  countBriefItems,
  EMPTY_CALL_BRIEF,
  formatCallBriefMarkdown,
  formatCallBriefShortNote
} = exports

const SAMPLE = {
  selectedTask: {
    key: 'invoices',
    tab: 'Supplier invoices',
    title: 'Supplier invoices',
    perWeek: 60,
    unit: 'invoices',
    handHoursWeek: 18,
    autoMinutesWeek: 30,
    caseStudySlug: 'ai-invoice-processing-approval'
  },
  savedProjects: [
    {
      slug: 'ai-invoice-processing-approval',
      title: 'Invoice Approval',
      platform: 'n8n',
      outcome: '3-way match'
    }
  ],
  savings: {
    people: 2,
    hours: 9,
    rate: 40,
    hoursByHandMonth: 78,
    hoursBackMonth: 47,
    savedMonth: 1872,
    savedYear: 22464,
    customized: true
  }
}

test('empty brief has zero count and plain mailto', () => {
  assert.equal(countBriefItems(EMPTY_CALL_BRIEF), 0)
  assert.equal(buildBriefMailto('ramonvallejerajr@gmail.com', EMPTY_CALL_BRIEF), 'mailto:ramonvallejerajr@gmail.com')
  assert.equal(formatCallBriefShortNote(EMPTY_CALL_BRIEF), '')
})

test('populated brief includes task, estimate, projects, and honest disclaimers', () => {
  assert.equal(countBriefItems(SAMPLE), 3)
  const md = formatCallBriefMarkdown(SAMPLE)

  assert.match(md, /Supplier invoices/)
  assert.match(md, /60% of the task can be automated/)
  assert.match(md, /illustrative/)
  assert.match(md, /Invoice Approval/)
  assert.match(md, /\$22,464/)
})

test('mailto stays safely bounded in length and encodes brief', () => {
  const url = buildBriefMailto('ramonvallejerajr@gmail.com', SAMPLE)

  assert.ok(url.startsWith('mailto:ramonvallejerajr@gmail.com?'))
  assert.ok(url.length < 2400)
  assert.match(url, /subject=Automation\+call\+brief/)
})

test('calendly prefill appends concise a1 note when populated and omits when empty', () => {
  const emptyUrl = buildCalendlyPrefillUrl('https://calendly.com/ramonvallejerajr/30min', 'localhost:3100', EMPTY_CALL_BRIEF)
  const fullUrl = buildCalendlyPrefillUrl('https://calendly.com/ramonvallejerajr/30min', 'localhost:3100', SAMPLE)

  assert.equal(new URL(emptyUrl).searchParams.has('a1'), false)
  assert.ok(new URL(fullUrl).searchParams.get('a1')?.includes('Supplier invoices'))
  assert.ok((new URL(fullUrl).searchParams.get('a1')?.length ?? 0) <= 380)
})
