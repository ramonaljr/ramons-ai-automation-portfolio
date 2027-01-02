import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const html = readFileSync(new URL('../public/dashboard/index.html', import.meta.url), 'utf8')

const TABS = [
  'overview',
  'projects',
  'ideas',
  'playbook',
  'board',
  'timeline',
  'calendar',
  'tools',
  'guides',
  'templates',
]

test('Client Desk renders skip link and collapsible sidebar shell', () => {
  assert.match(html, /<body>\s*<a class="skip-link" href="#main">Skip to main content<\/a>/)
  assert.match(html, /<aside class="desk-aside" id="desk-aside" aria-label="Client Desk sidebar">/)
  assert.match(html, /id="sb-toggle"/)
})

test('the client picker lives in the top bar, once, and never in the sidebar', () => {
  const top = html.match(/<header class="top" id="desk-top">[\s\S]*?<\/header>/)[0]
  const aside = html.match(/<aside class="desk-aside"[\s\S]*?<\/aside>/)[0]

  for (const id of ['cpick', 'cp-sel', 'cp-pct', 'cp-new', 'cp-del', 'cp-add']) {
    assert.match(top, new RegExp(`id="${id}"`))
    assert.equal(html.split(`id="${id}"`).length, 2, `${id} should appear once`)
  }

  assert.doesNotMatch(aside, /<select/)

  // The bar has to let the client menu hang below it.
  assert.doesNotMatch(html.match(/\n\.top\{[^}]*\}/)[0], /overflow:hidden/)
})

test('Client Desk menu is grouped into Work, This client and Library', () => {
  const nav = html.match(/<nav class="sb-nav" id="nav"[\s\S]*?<\/nav>/)[0]

  const groups = nav.split('<div class="sb-grp">').slice(1).map(group => [
    group.match(/sb-glbl">(.*?)</)[1],
    [...group.matchAll(/data-tab="(\w+)"/g)].map(match => match[1])
  ])

  assert.deepEqual(groups, [
    ['Work', ['overview', 'projects', 'board', 'timeline', 'calendar']],
    ['This client', ['playbook', 'tools']],
    ['Library', ['ideas', 'guides', 'templates']]
  ])
})

test('Client Desk sidebar has all 10 data-tab links and their counts', () => {
  const navMatch = html.match(/<nav class="sb-nav" id="nav"[\s\S]*?<\/nav>/)

  assert.ok(navMatch, 'expected #nav sidebar navigation')

  for (const tab of TABS) {
    assert.match(navMatch[0], new RegExp(`data-tab="${tab}"`))
  }

  assert.match(navMatch[0], /id="pcount"/)
  assert.match(navMatch[0], /id="icount"/)
  assert.match(navMatch[0], /id="iattn"/)
  assert.match(navMatch[0], /id="pbcount"/)
  assert.match(navMatch[0], /id="bcount"/)
  assert.match(navMatch[0], /id="ccount"/)
  assert.match(navMatch[0], /id="gcount"/)
  assert.match(navMatch[0], /id="tcount"/)
})

test('Templates count is dynamic (no hardcoded 23) and legacy #nav-more/#more-drop are removed', () => {
  assert.match(html, /<span class="count" id="tcount"><\/span>/)
  assert.doesNotMatch(html, /Templates<span class="count">23<\/span>/)
  assert.doesNotMatch(html, /id="nav-more"/)
  assert.doesNotMatch(html, /id="more-drop"/)
  assert.doesNotMatch(html, /id="more-btn"/)
  assert.doesNotMatch(html, /class="nav-more"/)
  assert.doesNotMatch(html, /class="nav-drop"/)
})

test('Brand switcher menu includes complete destinations and keyboard menu roles', () => {
  const ddMatch = html.match(/<div class="brand-drop" id="brand-dropdown"[\s\S]*?<\/div>\s*<\/div>/)

  assert.ok(ddMatch, 'expected #brand-dropdown')
  const dd = ddMatch[0]

  assert.match(dd, /role="menu"/)
  assert.match(dd, /role="menuitemradio"/)
  assert.match(dd, /role="menuitem"/)
  assert.match(dd, /href="#overview"/)
  assert.match(dd, /href="\/dashboards\/mission-control"/)
  assert.match(dd, /href="\/dashboards"/)
  assert.match(dd, /data-signout/)

  // Pipeline is a Mission Control page, not a dashboard: its shortcut sits at the foot of the sidebar.
  assert.match(html, /class="sb-pulse-desk" data-brand-dest="pipeline"/)
})

test('Client Desk matches Mission Control floating layout with true frosted glass and dark pulse footer', () => {
  assert.match(html, /\.app-shell\{display:grid;grid-template-columns:var\(--sb-w\) minmax\(0,1fr\);gap:18px/)
  assert.match(html, /class="sb-pulse"/)
  assert.match(html, /id="sb-stat-clients"/)
  assert.match(html, /id="sb-stat-tasks"/)
  assert.match(html, /<header class="top" id="desk-top">[\s\S]*?id="cmd-trigger"/)
  assert.match(html, /class="sb-pulse-desk"/)
  assert.match(html, /html\.walled :is\(\.desk-aside,\.top,\.mob-bar,\.card/)
  assert.match(html, /backdrop-filter:var\(--gf\)/)
})

test('Client Desk includes command palette, theme toggle, exit-door sign out, and mobile bottom bar', () => {
  assert.match(html, /<dialog id="cmddlg" class="cmd-dlg" aria-label="Command palette">/)
  assert.match(html, /id="cmd-q"/)
  assert.match(html, /id="cmd-list"/)
  assert.match(html, /id="themebtn"/)
  assert.match(html, /<button[^>]*id="lockbtn"[^>]*>[\s\S]*?<use href="#i-out"\/>/)
  assert.doesNotMatch(html, /<symbol id="i-ld"/)
  assert.match(html, /<nav class="mob-bar" id="mob-bar" aria-label="Primary mobile navigation">/)
  assert.match(html, /id="mob-bar-menu"/)
  assert.match(html, /<script type="application\/octet-stream" id="rv-payload">/)
})

test('Client Desk shows the bottom bar wherever the sidebar is hidden, so there is always a way to the menu', () => {
  const css = html.slice(html.indexOf('<style'), html.lastIndexOf('</style>'))


  // The breakpoint a rule sits in is the last @media opened before it.
  const breakpoint = rule => {
    const at = css.indexOf(rule)

    assert.ok(at > 0, `${rule} is missing`)

    return css.slice(0, at).match(/@media ?\(max-width: ?(\d+)px\)(?![\s\S]*@media)/)?.[1]
  }

  assert.equal(breakpoint('.mob-bar{display:flex'), breakpoint('html.mob-open .desk-aside{'))
  assert.match(css, /\.mob-bar:not\(:has\(\[aria-current="page"\]\)\) button\{/)
})
