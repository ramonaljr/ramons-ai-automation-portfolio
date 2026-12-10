import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/lib/mission-control/brain.ts', import.meta.url), 'utf8')

const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
})

const exports = {}

new Function('exports', 'require', outputText)(exports, require)

const { noteTopics, noteTitle, buildBrain, backlinks, searchBrain, runBrain, brainMarkdown } = exports

const memory = (id, content, over = {}) => ({
  id,
  engagementId: null,
  profile: 'mc-nash',
  kind: 'fact',
  content,
  status: 'active',
  missionId: null,
  createdAt: '2026-12-10T00:00:00Z',
  ...over
})

test('topics come from [[links]] once each, keeping the first spelling', () => {
  assert.deepEqual(noteTopics('Call [[Acme]] about [[n8n  flows]] and [[acme]] again'), ['Acme', 'n8n flows'])
  assert.deepEqual(noteTopics('No links here'), [])
  assert.deepEqual(noteTopics('[[]] and [[x]]'), ['x'])
})

test('titles drop the link brackets and stop at the first colon', () => {
  assert.equal(noteTitle('[[Acme]] prefers email: no calls before 10'), 'Acme prefers email')
  assert.equal(noteTitle('one two three four five six seven eight nine ten').endsWith('...'), true)
})

test('backlinks join notes that share a topic, and archived notes are left out', () => {
  const brain = buildBrain([
    memory('a', '[[Acme]] pays net 30'),
    memory('b', 'Invoice [[ACME]] by the 5th', { createdAt: '2026-12-11T00:00:00Z' }),
    memory('c', 'Unrelated fact here'),
    memory('d', '[[Acme]] old note', { status: 'archived' })
  ])

  assert.deepEqual(
    brain.notes.map(n => n.id),
    ['b', 'a', 'c']
  )
  assert.deepEqual(brain.topics, [{ name: 'ACME', key: 'acme', notes: ['b', 'a'] }])

  const a = brain.notes.find(n => n.id === 'a')

  assert.deepEqual(
    backlinks(a, brain.notes).map(n => n.id),
    ['b']
  )
})

test('search needs every word, across content, topics and kind', () => {
  const { notes } = buildBrain([
    memory('a', '[[Acme]] pays net 30'),
    memory('b', 'Prefers short emails', { kind: 'preference' })
  ])

  assert.deepEqual(
    searchBrain(notes, 'acme net').map(n => n.id),
    ['a']
  )
  assert.deepEqual(
    searchBrain(notes, 'preference').map(n => n.id),
    ['b']
  )
  assert.equal(searchBrain(notes, '  ').length, 2)
})

test('a run reads older active notes in scope and owns the notes proposed from it', () => {
  const { notes } = buildBrain([
    memory('general', 'General fact about the business'),
    memory('client', 'Fact for another client', { engagementId: '11111111-1111-4111-8111-111111111111' }),
    memory('later', 'Added after the run started', { createdAt: '2026-12-12T00:00:00Z' }),
    memory('proposed', 'Proposed by this run', { status: 'proposed', missionId: 'run1' })
  ])

  const result = runBrain(notes, { id: 'run1', createdAt: '2026-12-11T00:00:00Z', engagementId: null })

  assert.deepEqual(
    result.read.map(n => n.id),
    ['general']
  )
  assert.deepEqual(
    result.written.map(n => n.id),
    ['proposed']
  )
})

test('export groups notes by kind and keeps their topics', () => {
  const { notes } = buildBrain([
    memory('a', '[[Acme]] pays net 30'),
    memory('b', 'Use the Manila time zone', { kind: 'decision' })
  ])

  const text = brainMarkdown(notes, '2026-12-11T00:00:00Z')

  assert.match(text, /^# Mission Control Brain/)
  assert.ok(text.indexOf('## Decisions') < text.indexOf('## Facts'))
  assert.match(text, /\[\[Acme\]\]/)
  assert.ok(text.endsWith('\n'))
})
