import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

const modules = new Map()

/** Loads a module from src by its `@/` path, with everything it imports. */
function load(id) {
  if (modules.has(id)) return modules.get(id)
  assert.ok(id.startsWith('@/'), `Unexpected import ${id}`)

  const path = id.replace('@/', 'src/')

  if (path.endsWith('.json')) {
    modules.set(id, JSON.parse(readFileSync(path, 'utf8')))

    return modules.get(id)
  }

  const file = existsSync(`${path}.ts`) ? `${path}.ts` : `${path}/index.ts`

  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  })

  const mod = { exports: {} }

  modules.set(id, mod.exports)
  new Function('exports', 'require', 'module', outputText)(mod.exports, load, mod)

  return mod.exports
}

const { loadDemo } = load('@/lib/demos')
const { plan } = load('@/lib/demos/plan')

const slugs = readdirSync('src/content/demos')
  .filter(file => file.endsWith('.layout.json'))
  .map(file => file.replace('.layout.json', ''))

test('every layout belongs to a demo', () => {
  assert.equal(slugs.length, 16)
  for (const slug of slugs) assert.ok(loadDemo(slug), slug)
})

for (const slug of slugs) {
  test(`${slug}: every scenario reaches each step it has data for and each result card`, async () => {
    const { layout, scenarios } = await loadDemo(slug)
    const runs = scenarios(new Date('2026-12-22T09:00:00Z'))

    // Sub-nodes and tools work inside an agent, so they are never steps of their own.
    const helpers = new Set(layout.nodes.filter(n => n.shape === 'sub' || n.shape === 'tool').map(n => n.name))

    assert.ok(runs.length > 0)

    const missed = runs.flatMap(run => {
      const reached = new Set(plan(layout, run).steps)
      const steps = Object.keys(run.output).filter(name => !helpers.has(name) && !reached.has(name))
      const cards = (run.outcomes ?? []).filter(card => !reached.has(card.node))

      return [
        ...steps.map(name => `${run.id}: step "${name}"`),
        ...cards.map(card => `${run.id}: ${card.kind} card for "${card.node}"`)
      ]
    })

    assert.deepEqual(missed, [])
  })
}
