import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

function load(path) {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const mod = { exports: {} }

  new Function('exports', 'require', 'module', outputText)(mod.exports, () => ({}), mod)

  return mod.exports
}

const { NAV_ENTRIES } = load('src/lib/nav-menu.ts')
const items = label => NAV_ENTRIES.find(entry => entry.label === label).menu.items

test('the Services menu lists every service under its real name', () => {
  const { SERVICES } = load('src/lib/portfolio.ts')

  assert.deepEqual(
    items('Services').map(item => [item.href, item.title]),
    SERVICES.map(service => [`/services/${service.slug}`, service.title])
  )
})

test('the Blog menu matches published articles', () => {
  for (const { href, title, description } of items('Blog')) {
    const post = readFileSync(`src/content${href}.mdx`, 'utf8')

    assert.ok(post.includes(`title: '${title}'`), title)
    assert.ok(post.includes(`category: '${description}'`), description)
  }
})

test('the Portfolio menu says how many sample websites there are, and its images exist', () => {
  const { SAMPLE_DEMOS } = load('src/lib/sample-demos.ts')

  assert.equal(SAMPLE_DEMOS.length, 10, 'Update "Ten sample websites" in nav-menu.ts')
  for (const { image } of items('Portfolio')) if (image) assert.ok(existsSync(`public${image}`), image)
})
