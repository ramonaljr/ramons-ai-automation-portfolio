import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

const { outputText } = ts.transpileModule(readFileSync('src/lib/agent-run.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
})

const mod = { exports: {} }

new Function('exports', 'module', outputText)(mod.exports, mod)

const { runProblems, placeStates } = mod.exports
const published = JSON.parse(readFileSync('src/content/agent-runs/solar-quote-team.json', 'utf8'))
const run = { ...published, draft: undefined }

const copy = change => {
  const next = structuredClone(run)

  change(next)

  return runProblems(next)
}

// Fails on purpose until a real run replaces the placeholder.
test('the published run is real, complete and safe to show', () => assert.deepEqual(runProblems(published), []))

test('the rules accept a complete run', () => assert.deepEqual(runProblems(run), []))

test('a run where nothing was sent back is refused', () => {
  const problems = copy(next => next.steps.forEach(step => step.status === 'rejected' && (step.status = 'done')))

  assert.ok(problems.includes('No hand-off was sent back'))
})

test('a run with a real email address is refused', () => {
  assert.deepEqual(copy(next => (next.reply.body += ' someone@gmail.com')), ['A real email address is in the run'])
})

test('a run that skips the person is refused', () => {
  assert.ok(copy(next => next.steps.splice(-2, 1)).includes('The person must approve right before the reply is saved'))
})

test('the map marks who has the work now, and everything as done at the end', () => {
  const sentBack = run.steps.findIndex(step => step.status === 'rejected')

  assert.equal(placeStates(run, 0).lead, 'active')
  assert.equal(placeStates(run, sentBack).checker, 'done')
  assert.equal(placeStates(run, sentBack).sales, 'rejected')
  assert.equal(placeStates(run, run.steps.length - 2).owner, 'waiting')
  assert.ok(Object.values(placeStates(run, run.steps.length - 1)).every(state => state === 'done'))
})
