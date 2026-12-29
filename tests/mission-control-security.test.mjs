// Attack tests: each one tries something a hostile caller might send and checks it is refused.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function load(path, stubs = {}) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const exports = {}

  new Function('exports', 'require', outputText)(exports, id => stubs[id] ?? require(id))

  return exports
}

const security = load('src/lib/security.ts')
const limits = load('src/lib/rate-limit.ts')
const events = load('src/lib/mission-control/events.ts')
const tools = load('src/lib/mission-control/tool-registry.ts')
const desk = load('src/lib/client-desk/pipeline.ts')
const config = load('next.config.ts').default

// Samples are split so this file never holds a whole secret-shaped string.
const join = (...parts) => parts.join('')

test('error text loses tokens, keys and email addresses', () => {
  const jwt = join('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJzdWIiOiIxMjM0NSJ9', '.', 'c2lnbmF0dXJlLXZhbHVl')
  const hex = 'ab'.repeat(32)

  const dirty = [
    `Bearer ${jwt}`,
    `key ${hex}`,
    'mail ramon@example.com',
    join('sk_', 'live_', 'abcdefghijklmnop'),
    'password=hunter2hunter2',
    join('ghp_', 'a'.repeat(30))
  ].join(' | ')

  const clean = security.scrubText(dirty)

  for (const leak of [jwt, hex, 'ramon@example.com', 'abcdefghijklmnop', 'hunter2hunter2', 'a'.repeat(30)]) {
    assert.ok(!clean.includes(leak), `leaked ${leak.slice(0, 12)}`)
  }

  assert.ok(security.scrubText('x'.repeat(2000)).length <= 503)
  assert.equal(security.scrubText('Mission not found.'), 'Mission not found.')
})

test('webhook events older than 30 days or in the future are refused', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')

  assert.equal(security.eventIsFresh('2026-12-10T11:59:00Z', now), true)
  assert.equal(security.eventIsFresh('2026-11-12T12:00:00Z', now), true)
  assert.equal(security.eventIsFresh('2026-11-01T12:00:00Z', now), false)
  assert.equal(security.eventIsFresh('2026-12-10T12:30:00Z', now), false)
  assert.equal(security.eventIsFresh('not a date', now), false)
})

test('a flood of requests is cut off and told when to retry', () => {
  const key = `test:${Math.random()}`
  const now = 1_000

  for (let i = 0; i < 5; i += 1) assert.equal(limits.consumeRateLimit(key, 5, 60_000, now).allowed, true)
  const refused = limits.consumeRateLimit(key, 5, 60_000, now + 1000)

  assert.equal(refused.allowed, false)
  assert.equal(refused.retryAfterSeconds, 59)
  assert.equal(limits.blockedFor(key, 5, now + 1000), 59)
  assert.equal(limits.blockedFor(key, 5, now + 61_000), 0)
  assert.equal(limits.blockedFor('never-seen', 5, now), 0)
})

test('business events reject extra fields, control characters and odd references', () => {
  const good = {
    type: 'crm.lead_received',
    eventId: 'lead-1',
    occurredAt: '2026-12-10T10:00:00Z',
    summary: 'New lead',
    references: ['crm:1']
  }

  assert.equal(events.businessEventSchema.safeParse(good).success, true)
  assert.equal(events.businessEventSchema.safeParse({ ...good, owner: 'someone-else' }).success, false)
  assert.equal(events.businessEventSchema.safeParse({ ...good, summary: 'a\u0000b' }).success, false)
  assert.equal(events.businessEventSchema.safeParse({ ...good, type: 'admin.grant' }).success, false)
  assert.equal(events.businessEventSchema.safeParse({ ...good, references: ['../../etc/passwd'] }).success, false)
  assert.equal(events.businessEventSchema.safeParse({ ...good, references: [] }).success, false)
  assert.equal(events.businessEventSchema.safeParse({ ...good, summary: 'x'.repeat(1201) }).success, false)
})

test('intake key commands are strict', () => {
  const schema = events.intakeKeyCommandSchema

  assert.equal(schema.safeParse({ action: 'create', source: 'crm' }).success, true)
  assert.equal(schema.safeParse({ action: 'create', source: 'crm', label: 'n8n' }).success, true)
  assert.equal(schema.safeParse({ action: 'create', source: 'root' }).success, false)
  assert.equal(schema.safeParse({ action: 'create', source: 'crm', key: 'mine' }).success, false)
  assert.equal(schema.safeParse({ action: 'create', source: 'crm', label: 'a\nb' }).success, false)
  assert.equal(schema.safeParse({ action: 'revoke', id: "1' or '1'='1" }).success, false)
  assert.equal(schema.safeParse({ action: 'delete_all' }).success, false)
})

test('lead intake refuses unknown fields and a bad lead key', () => {
  assert.equal(desk.leadIngestSchema.safeParse({ leadKey: 'x', name: 'A', owner: 'other' }).success, false)
  assert.equal(desk.leadIngestSchema.safeParse({ leadKey: 'a b', name: 'A' }).success, false)
})

test('tool switches ignore prototype keys and unknown tools', () => {
  const parsed = tools.parseSwitches(JSON.parse('{"__proto__": false, "constructor": false, "web_fetch": false}'))

  assert.deepEqual(Object.keys(parsed), ['web_fetch'])
  assert.equal(tools.isToolEnabled('__proto__', parsed), true)
  assert.equal(tools.findTool('__proto__'), null)
})

test('every page and API reply carries the security headers', async () => {
  const rules = await config.headers()
  const find = source => rules.find(rule => rule.source === source)?.headers ?? []
  const value = (headers, key) => headers.find(h => h.key === key)?.value ?? ''

  const site = find('/:path*')

  assert.match(value(site, 'Strict-Transport-Security'), /max-age=\d{8,}/)
  assert.equal(value(site, 'X-Content-Type-Options'), 'nosniff')
  assert.match(value(site, 'Permissions-Policy'), /camera=\(\)/)

  const api = find('/api/:path*')

  assert.match(value(api, 'Content-Security-Policy'), /default-src 'none'/)

  for (const source of ['/dashboards', '/dashboards/:path*', '/login']) {
    const headers = find(source)
    const csp = value(headers, 'Content-Security-Policy')

    assert.match(csp, /frame-ancestors 'none'/, source)
    assert.match(csp, /object-src 'none'/, source)
    assert.ok(!csp.includes('unsafe-eval'), source)
    assert.equal(value(headers, 'X-Frame-Options'), 'DENY', source)
    assert.match(value(headers, 'X-Robots-Tag'), /noindex/, source)
  }
})

test('Client Desk only runs its own inline script, never an injected one', async () => {
  const rules = await config.headers()
  const html = readFileSync(new URL('../public/dashboard/index.html', import.meta.url), 'utf8')
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => code)

  assert.equal(inline.length, 1)

  for (const source of ['/dashboard', '/dashboard/:path*']) {
    const csp = rules.find(rule => rule.source === source).headers.find(h => h.key === 'Content-Security-Policy').value
    const scripts = csp.split('; ').find(part => part.startsWith('script-src'))

    assert.ok(scripts.includes(createHash('sha256').update(inline[0]).digest('base64')), source)
    assert.doesNotMatch(scripts, /unsafe-|https?:|\*/, source)
    assert.match(csp, /frame-ancestors 'none'/, source)
    assert.match(csp, /base-uri 'none'/, source)
  }

  // With that policy an inline handler would silently do nothing, so the page must not have one.
  assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ''), /\son[a-z]+=["']/)
})

test('demos open only on their own address, which shows nothing else', async () => {
  const redirects = await config.redirects()
  const forHost = host => redirects.filter(rule => rule.has?.some(({ value }) => new RegExp(`^${value}$`).test(host)))
  const toDemosRules = forHost('ramonvallejera.com')
  const [toSite] = forHost('demos.ramonvallejera.com')

  assert.ok(toDemosRules.length >= 1, 'Expected at least one redirect from ramonvallejera.com to demos host')

  for (const rule of toDemosRules) {
    assert.ok(rule.destination.startsWith('https://demos.ramonvallejera.com/'), rule.destination)
  }

  assert.ok(
    !toDemosRules[0].source.includes('accounting-demo'),
    'Root /accounting-demo on ramonvallejera.com must serve Alder & Finch dashboard natively'
  )
  assert.ok(
    toDemosRules.some(rule => rule.source === '/accounting-demo/:path+'),
    'Subpaths under /accounting-demo/* must still forward to demos.ramonvallejera.com'
  )

  assert.equal(toSite.destination, 'https://ramonvallejera.com/')
  assert.equal(forHost('demosXramonvallejera.com').length, 0)

  const kept = new RegExp(`^/${toSite.source.slice('/:path('.length, -1)}$`)

  for (const path of ['/dashboard', '/dashboards/mission-control', '/login', '/api/client-desk', '/', '/solar-demos']) assert.match(path, kept, path)

  const rw = await config.rewrites()
  const beforeFiles = Array.isArray(rw) ? [] : (rw.beforeFiles ?? [])
  const rewriteList = Array.isArray(rw) ? rw : [...beforeFiles, ...(rw.afterFiles ?? [])]

  for (const { source } of rewriteList) {
    if (source.endsWith('-demo')) assert.doesNotMatch(source, kept, source)
  }

  const acctRewrite = beforeFiles.find(rule => rule.source === '/accounting-demo')

  assert.ok(acctRewrite, 'Expected /accounting-demo rewrite in beforeFiles')
  assert.ok(
    acctRewrite.has?.some(({ type, value }) => type === 'host' && new RegExp(`^${value}$`).test('demos.ramonvallejera.com')),
    '/accounting-demo rewrite must be scoped to demos.ramonvallejera.com only'
  )
})

test('/dashboards/pipeline inherits strict DENY and frame-ancestors none now that iframe framing is gone', async () => {
  const rules = await config.headers()
  const index = source => rules.findIndex(rule => rule.source === source)

  // No standalone SAMEORIGIN framing override should exist anymore.
  assert.equal(index('/dashboards/pipeline'), -1)

  const headers = rules[index('/dashboards/:path*')]?.headers ?? []
  const value = key => headers.find(h => h.key === key)?.value ?? ''

  assert.match(value('Content-Security-Policy'), /frame-ancestors 'none'/)
  assert.doesNotMatch(value('Content-Security-Policy'), /frame-ancestors 'self'/)
  assert.match(value('Content-Security-Policy'), /object-src 'none'/)
  assert.equal(value('X-Frame-Options'), 'DENY')
  assert.match(value('X-Robots-Tag'), /noindex/)
})

test('the secret scan catches common keys and lets ordinary code through', async () => {
  const scan = await import('../scripts/secret-scan.mjs')

  const samples = [
    join('-----BEGIN ', 'RSA PRIVATE KEY-----'),
    join('AKIA', 'ABCDEFGHIJKLMNOP'),
    join('const t = "', 'ghp_', 'b'.repeat(36), '"'),
    join('sk_', 'live_', 'c'.repeat(24)),
    join('apiKey = "', 'd'.repeat(24), '"'),
    join('eyJ', 'e'.repeat(12), '.eyJ', 'f'.repeat(12), '.', 'g'.repeat(12))
  ]

  for (const sample of samples) assert.equal(scan.scanText(sample).length, 1, sample.slice(0, 10))
  assert.equal(scan.scanText('const apiKey = process.env.API_KEY').length, 0)
  assert.equal(scan.scanText(join('apiKey = "', 'd'.repeat(24), '" // secret-scan: allow')).length, 0)
  assert.equal(scan.blockedFile('.env.local'), true)
  assert.equal(scan.blockedFile('.env.example'), false)
  assert.equal(scan.blockedFile('certs/server.pem'), true)
  assert.equal(scan.blockedFile('src/env.ts'), false)
})

test('getMissionOwner rejects malformed bearer tokens before calling Supabase Auth', async () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const prevOwner = process.env.IDEA_OWNER_ID

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-key'
  process.env.IDEA_OWNER_ID = '00000000-0000-4000-a000-000000000001'

  let createClientCalls = 0
  let getUserCalls = 0

  const ownerMod = load('src/lib/mission-control/owner.ts', {
    '@supabase/supabase-js': {
      createClient: () => {
        createClientCalls += 1

        return {
          auth: {
            getUser: async () => {
              getUserCalls += 1

              return { data: { user: null }, error: { message: 'invalid' } }
            }
          }
        }
      }
    },
    'next/server': {
      NextResponse: {
        json: (body, init = {}) =>
          new Response(JSON.stringify(body), {
            status: init.status ?? 200,
            headers: { 'content-type': 'application/json', ...(init.headers ?? {}) }
          })
      }
    },
    '@/lib/rate-limit': limits,
    '@/lib/security': security
  })

  try {
    const req = (auth, ip) =>
      new Request('https://ramonvallejera.com/api/mission-control/overview', {
        headers: {
          ...(auth ? { authorization: auth } : {}),
          'x-forwarded-for': ip
        }
      })

    for (const [idx, bad] of ['', 'Bearer not-a-jwt', 'Bearer abc.def.ghi', 'Bearer eyJbad..sig', 'Basic dXNlcjpwYXNz'].entries()) {
      const res = await ownerMod.getMissionOwner(req(bad, `198.51.100.${idx + 1}`))

      assert.equal(res.response?.status, 401, `expected 401 for ${bad || '<empty>'}`)
      assert.match(res.response?.headers.get('cache-control') ?? '', /private, no-store/)
    }

    assert.equal(createClientCalls, 0)
    assert.equal(getUserCalls, 0)

    const shapedJwt = join('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJzdWIiOiIxMjM0NSJ9', '.', 'c2lnbmF0dXJlLXZhbHVl')
    const checked = await ownerMod.getMissionOwner(req(`Bearer ${shapedJwt}`, '198.51.100.99'))

    assert.equal(checked.response?.status, 401)
    assert.equal(createClientCalls, 1)
    assert.equal(getUserCalls, 1)
  } finally {
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl
    if (prevKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevKey
    if (prevOwner === undefined) delete process.env.IDEA_OWNER_ID
    else process.env.IDEA_OWNER_ID = prevOwner
  }
})

test('safeHttpsUrl allows only clean https URLs without credentials or CSS-breaking characters', () => {
  const source = readFileSync(
    new URL('../src/app/(dashboard)/dashboards/mission-control/components/tokari-ui.tsx', import.meta.url),
    'utf8'
  )

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022
    }
  })

  const stub = new Proxy(() => null, { get: () => () => null })
  const exports = {}

  new Function('exports', 'require', outputText)(exports, () => stub)

  assert.equal(exports.safeHttpsUrl('https://example.com/jobs/123?ref=mc'), 'https://example.com/jobs/123?ref=mc')
  assert.equal(exports.safeHttpsUrl('  https://ramonvallejera.com/path  '), 'https://ramonvallejera.com/path')

  for (const bad of [
    null,
    undefined,
    '',
    'http://example.com',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://user:pass@example.com/',
    'https://example.com/a"b',
    "https://example.com/a'b",
    'https://example.com/a(b)',
    'https://example.com/a<b',
    'https://example.com/has space',
    'https://example.com/a\\b'
  ]) {
    assert.equal(exports.safeHttpsUrl(bad), '', `expected empty string for ${String(bad)}`)
  }
})

test('SSE endpoints send private no-store no-transform Cache-Control headers', () => {
  for (const routePath of [
    'src/app/api/mission-control/live/route.ts',
    'src/app/api/mission-control/hub/stream/route.ts'
  ]) {
    const source = readFileSync(new URL(`../${routePath}`, import.meta.url), 'utf8')

    assert.match(source, /'Cache-Control':\s*'private,\s*no-store,\s*no-transform'/, routePath)
  }
})

test('/api/mission-control/actions/authorize enforces blockedFor lockout', () => {
  const source = readFileSync(new URL('../src/app/api/mission-control/actions/authorize/route.ts', import.meta.url), 'utf8')

  assert.match(source, /blockedFor\(failureKey,\s*30\)/)
  assert.match(source, /if\s*\(wait\)\s*return tooMany\(wait\)/)
  assert.match(source, /consumeRateLimit\(failureKey,\s*30,\s*10\s*\*\s*60_000\)/)
})

test('roles route maps department slug aliases to real markdown files', () => {
  const source = readFileSync(new URL('../src/app/api/mission-control/roles/route.ts', import.meta.url), 'utf8')

  for (const [slug, file] of [
    ['sales-revenue-ops', 'sales.md'],
    ['delivery-client-ops', 'delivery.md'],
    ['finance-back-office', 'finance.md']
  ]) {
    assert.match(source, new RegExp(`'${slug}':\\s*'${file}'`))
    assert.equal(existsSync(new URL(`../integrations/hermes/mission-control/roles/${file}`, import.meta.url)), true)
  }
})

test('governance panel does not double-parse already-flattened route payloads', () => {
  const source = readFileSync(
    new URL('../src/app/(dashboard)/dashboards/mission-control/components/governance-panel.tsx', import.meta.url),
    'utf8'
  )

  assert.doesNotMatch(source, /\bparseGovernance\(/)
  assert.doesNotMatch(source, /\bparseTokenCapital\(/)
})

test('POST routes check UTF-8 byte length and content-length; ingest-key rate-limits and caps body', () => {
  for (const routePath of [
    'src/app/api/mission-control/missions/retry/route.ts',
    'src/app/api/mission-control/tools/route.ts',
    'src/app/api/mission-control/subscriptions/route.ts',
    'src/app/api/mission-control/agents/route.ts'
  ]) {
    const source = readFileSync(new URL(`../${routePath}`, import.meta.url), 'utf8')

    assert.match(source, /content-length/, `${routePath} missing content-length pre-check`)
    assert.match(source, /Buffer\.byteLength\([^,]+,\s*'utf8'\)/, `${routePath} missing UTF-8 byteLength check`)
  }

  const ingestKey = readFileSync(new URL('../src/app/api/client-desk/ingest-key/route.ts', import.meta.url), 'utf8')

  assert.match(ingestKey, /consumeRateLimit\(/)
  assert.match(ingestKey, /content-length/)
  assert.match(ingestKey, /Buffer\.byteLength\(raw,\s*'utf8'\)/)
})
