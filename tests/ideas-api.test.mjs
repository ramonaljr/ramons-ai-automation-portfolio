import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

function transpileWithMocks(filePath, mocks) {
  const source = readFileSync(filePath, 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const mod = { exports: {} }

  const req = (id) => {
    if (id in mocks) return mocks[id]

    if (id === 'next/server') {
      return {
        NextResponse: {
          json(data, init = {}) {
            return {
              status: init.status ?? 200,
              headers: init.headers ?? {},
              async json() {
                return data
              }
            }
          }
        }
      }
    }

    throw new Error(`Unexpected import ${id}`)
  }

  const fn = new Function('exports', 'require', 'module', outputText)

  fn(mod.exports, req, mod)

  return mod.exports
}

const ownerMod = transpileWithMocks('src/lib/ideas/owner.ts', {
  '@supabase/supabase-js': {
    createClient() {
      return {
        auth: {
          async getUser() {
            return { data: { user: { id: 'owner-1' } }, error: null }
          }
        }
      }
    }
  }
})

test('getIdeasOwner rejects missing Bearer token with 401 and Cache-Control private, no-store', async () => {
  const res = await ownerMod.getIdeasOwner(new Request('http://localhost/api/ideas/runs'))

  assert.ok('response' in res)
  assert.equal(res.response.status, 401)
  assert.equal(res.response.headers['Cache-Control'], 'private, no-store')
})

test('getIdeasOwner accepts matching owner Bearer token', async () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const prevOwner = process.env.IDEA_OWNER_ID

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key'
  process.env.IDEA_OWNER_ID = 'owner-1'

  try {
    const req = new Request('http://localhost/api/ideas/runs', {
      headers: { Authorization: 'Bearer valid-jwt' }
    })

    const res = await ownerMod.getIdeasOwner(req)

    assert.equal(res.owner, 'owner-1')
    assert.ok(res.db)
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevKey
    process.env.IDEA_OWNER_ID = prevOwner
  }
})
