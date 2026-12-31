import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../src/app/(dashboard)/dashboards/mission-control/', import.meta.url)

const [app, shell, touch, page] = await Promise.all(
  ['mission-control.tsx', 'mc-shell.css', 'mc-touch.css', 'page.tsx'].map(file =>
    readFile(new URL(file, root), 'utf8')
  )
)

test('the phone bar shows at the same width where the sidebar becomes a drawer', () => {
  assert.match(app, /<nav className='mc-v2-bar' aria-label='Main pages'>/)
  assert.match(app, /aria-label='Open navigation menu'/)
  assert.match(shell, /@media \(max-width: 900px\)/)

  const phones = touch.slice(touch.indexOf('@media (max-width: 900px)'))

  assert.match(phones, /\.mc-v2-bar \{[^}]*display: (flex|grid)/)
  assert.match(phones, /min-height: 44px/)
})

test('the button sizes load after the other Mission Control styles', () => {
  const styles = [...page.matchAll(/import '\.\/([\w-]+\.css)'/g)].map(match => match[1])

  assert.equal(styles.at(-1), 'mc-touch.css')
})
