import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/lib/mission-control/shared-appearance.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const mod = {}

new Function('require', 'exports', js)(require, mod)
const { parseDeskSettings, wallpaperAttr, resetGlass, DESK_DEFAULTS } = mod

const owner = '11111111-2222-3333-4444-555555555555'
const pic = `${owner}/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg`

test('reads the Desk settings shape as stored, from an object or JSON text', () => {
  const stored = { wall: { kind: 'asset', id: pic }, mine: [pic], tint: 'dark', frost: 80, blur: 12, dim: 20, film: true }

  assert.deepEqual(parseDeskSettings(stored), stored)
  assert.deepEqual(parseDeskSettings(JSON.stringify(stored)), stored)
})

test('falls back to the defaults for missing, unknown or unsafe values', () => {
  assert.deepEqual(parseDeskSettings(null), DESK_DEFAULTS)
  assert.deepEqual(parseDeskSettings('not json'), DESK_DEFAULTS)

  const parsed = parseDeskSettings({
    wall: { kind: 'preset', id: 'obsidian' },
    mine: ['../../etc/passwd', pic, 42],
    tint: 'neon',
    frost: 400,
    blur: -5,
    dim: 'x',
    film: 'yes'
  })

  assert.equal(DESK_DEFAULTS.frost, 76)
  assert.deepEqual(parsed.wall, DESK_DEFAULTS.wall)
  assert.deepEqual(parsed.mine, [pic])
  assert.equal(parsed.tint, 'light')
  assert.equal(parsed.frost, 92)
  assert.equal(parseDeskSettings({ frost: 10 }).frost, 68)
  assert.equal(parsed.blur, 0)
  assert.equal(parsed.dim, DESK_DEFAULTS.dim)
  assert.equal(parsed.film, false)
  assert.deepEqual(parseDeskSettings({ wall: { kind: 'asset', id: 'https://evil.example/x.jpg' } }).wall, DESK_DEFAULTS.wall)
})

test('maps each wallpaper kind to the attribute Mission Control styles', () => {
  assert.equal(wallpaperAttr({ kind: 'preset', id: 'tokyo' }), 'tokyo')
  assert.equal(wallpaperAttr({ kind: 'asset', id: pic }), 'custom')
  assert.equal(wallpaperAttr({ kind: 'data' }), 'custom')
  assert.equal(wallpaperAttr({ kind: 'none' }), 'paper')
})

test('reset glass keeps the wallpaper and uploaded pictures', () => {
  const mine = { ...DESK_DEFAULTS, wall: { kind: 'asset', id: pic }, mine: [pic], frost: 90, tint: 'dark' }
  const reset = resetGlass(mine)

  assert.deepEqual(reset.wall, mine.wall)
  assert.deepEqual(reset.mine, [pic])
  assert.equal(reset.frost, DESK_DEFAULTS.frost)
  assert.equal(reset.tint, DESK_DEFAULTS.tint)
})
