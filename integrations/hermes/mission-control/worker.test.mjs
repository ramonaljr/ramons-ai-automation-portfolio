import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createWorker, readConfiguration } from './worker.mjs'

const env = {
  MISSION_CONTROL_HERMES_WORKER_ENABLED: 'true',
  NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-anon',
  MISSION_CONTROL_HERMES_WORKER_KEY: 'a'.repeat(64),
  MISSION_CONTROL_HERMES_RUNS_URL: 'http://127.0.0.1:8642',
  MISSION_CONTROL_HERMES_API_KEY_NASH: 'fake-hermes'
}

const attemptId = '123e4567-e89b-42d3-a456-426614174000'

const lease = {
  attemptId,
  profile: 'nash',
  purpose: 'assignment',
  missionTitle: 'Lead review',
  objective: 'Prepare routing',
  title: 'Qualify lead',
  instructions: 'Summarize evidence',
  sourceContext: 'Approved fictional evidence',
  operatingContext: {
    library: [
      {
        id: 'sop-1',
        kind: 'sop',
        version: 2,
        title: 'Qualification SOP',
        scope: 'engagement',
        content: 'Confirm the stated budget before scoring.'
      }
    ]
  }
}

function fixture({
  toolsets = [],
  status,
  output,
  requestedLease = lease,
  allowReviews = false,
  versionMissing = false,
  acceptResult = true
} = {}) {
  const calls = []

  const config = readConfiguration({
    ...env,
    MISSION_CONTROL_HERMES_AUTO_REVIEW_ENABLED: String(allowReviews)
  })

  const worker = createWorker(config, {
    wait: async () => {},
    fetcher: async (url, options) => {
      const path = new URL(url).pathname
      const payload = options.body ? JSON.parse(options.body) : undefined

      calls.push({ path, payload, headers: options.headers })
      if (path.includes('/p/nash/')) assert.equal(options.headers.Authorization, 'Bearer fake-hermes')

      if (path.endsWith('/v1/capabilities'))
        return Response.json({
          object: 'hermes.api_server.capabilities',
          auth: { required: true },
          features: { run_submission: true, run_status: true }
        })
      if (path.endsWith('/v1/toolsets')) return Response.json(toolsets)
      if (path.endsWith('/health/detailed')) return Response.json({ status: 'healthy' })
      if (path.endsWith('_tick_schedules'))
        return versionMissing ? Response.json({ code: 'PGRST202' }, { status: 404 }) : Response.json(null)
      if (path.endsWith('_lease')) return Response.json(requestedLease)
      if (path.endsWith('/v1/runs')) return Response.json({ run_id: 'run_hermes123' }, { status: 202 })
      if (path.endsWith('_record_run')) return Response.json(true)
      if (path.endsWith('_finish')) return Response.json(acceptResult)
      if (path.endsWith('/v1/runs/run_hermes123'))
        return Response.json({
          run_id: 'run_hermes123',
          session_id: `mc-${attemptId}`,
          status: status ?? 'completed',
          output:
            output ??
            JSON.stringify({
              status: 'submitted',
              text: 'Lead supplied a confirmed timeline. Request the budget before routing.'
            }),
          usage: { input_tokens: 20, output_tokens: 4, cost_usd: 0.001, ignored: 'private' }
        })
      throw new Error('Unexpected fixture request')
    }
  })

  return { worker, calls }
}

test('worker is opt-in and never sends profile keys to a remote Hermes listener', () => {
  assert.equal(readConfiguration({}), null)
  assert.throws(() => readConfiguration({ ...env, MISSION_CONTROL_HERMES_RUNS_URL: 'https://example.com' }))
})

test('a profile prefix routes to separate Hermes profiles and keeps key names per assignee', () => {
  const config = readConfiguration({ ...env, MISSION_CONTROL_HERMES_PROFILE_PREFIX: 'mc-' })
  assert.deepEqual(config.targets.map(({ assignee, profile, origin }) => ({ assignee, profile, origin })), [
    { assignee: 'nash', profile: 'mc-nash', origin: 'http://127.0.0.1:8642/p/mc-nash' }
  ])
  assert.equal(readConfiguration(env).targets[0].profile, 'nash')
  for (const bad of ['mc', 'MC-', '../', 'mc--', '-']) {
    assert.throws(() => readConfiguration({ ...env, MISSION_CONTROL_HERMES_PROFILE_PREFIX: bad }), /prefix/)
  }
})

test('reads the wrapped toolset list from Hermes 0.23 and still blocks an enabled tool', async () => {
  const off = { object: 'list', platform: 'api_server', data: [{ name: 'terminal', enabled: false, tools: ['terminal'] }] }
  const on = { ...off, data: [{ name: 'terminal', enabled: true, tools: ['terminal'] }] }
  for (const [toolsets, expected] of [[off, 'ready'], [on, 'tools_enabled'], [{ object: 'list' }, 'tools_enabled']]) {
    const { worker, calls } = fixture({ toolsets, requestedLease: null })
    assert.equal(await worker.tick(), 'idle')
    assert.deepEqual(calls.at(-1).payload.p_profile_status, { nash: expected })
  }
})

test('scopes the assignment prompt to the current step and asks for the receipt only at handoff', async () => {
  const instructionsFor = async stepKey => {
    const { worker, calls } = fixture({ requestedLease: { ...lease, stepKey } })

    await worker.tick()

    return calls.find(({ path }) => path === '/p/nash/v1/runs').payload.instructions
  }

  const scope = await instructionsFor('scope')

  assert.match(scope, /Complete only the current step/)
  assert.match(scope, /their absence is expected/)
  assert.doesNotMatch(scope, /ClickUp receipt/)
  assert.match(await instructionsFor('handoff'), /exact verified ClickUp receipt URL/)
})

test('runs the named Hermes profile and submits only observed output and usage', async () => {
  const { worker, calls } = fixture({ versionMissing: true })

  assert.equal(await worker.tick(), 'submitted')
  const admission = calls.find(({ path }) => path === '/p/nash/v1/runs')

  assert.equal(admission.headers['Idempotency-Key'], attemptId)
  assert.equal(JSON.parse(admission.payload.input).reportedSource, lease.sourceContext)
  assert.deepEqual(JSON.parse(admission.payload.input).operatingContext, lease.operatingContext)
  assert.deepEqual(calls.filter(({ path }) => path.endsWith('_record_run')).at(-1).payload.p_usage, {
    input_tokens: 20,
    output_tokens: 4,
    cost_usd: 0.001
  })
  const completion = calls.at(-1)

  assert.equal(completion.payload.p_output, 'Lead supplied a confirmed timeline. Request the budget before routing.')
  assert.equal(completion.payload.p_block_reason, null)
})

test('readiness refuses enabled tools and still ticks due schedules', async () => {
  const { worker, calls } = fixture({
    toolsets: [{ enabled: true, tools: ['terminal'] }],
    requestedLease: null
  })

  assert.equal(await worker.tick(), 'idle')
  assert.deepEqual(calls.at(-1).payload.p_profile_status, { nash: 'tools_enabled' })
  assert.equal(
    calls.some(({ path }) => path.endsWith('_tick_schedules')),
    true
  )
  assert.equal(
    calls.some(({ path }) => path.endsWith('/v1/runs')),
    false
  )
})

test('a failed native run blocks the assignment and omits provider text', async () => {
  const { worker, calls } = fixture({ status: 'failed' })

  assert.equal(await worker.tick(), 'blocked')
  assert.equal(calls.at(-1).payload.p_output, null)
  assert.equal(calls.at(-1).payload.p_block_reason, 'execution')
})

test('receiving review goes through its own receipt function', async () => {
  const review = { decision: 'accept', quote: 'Lead supplied a confirmed timeline.', reason: 'Matches source.' }

  const { worker, calls } = fixture({
    allowReviews: true,
    requestedLease: { ...lease, purpose: 'review' },
    output: JSON.stringify(review)
  })

  assert.equal(await worker.tick(), 'review_reported')
  assert.equal(calls.find(({ path }) => path.endsWith('_lease')).payload.p_allow_reviews, true)
  assert.match(
    calls.find(({ path }) => path.endsWith('/v1/runs')).payload.instructions,
    /receiving or governance profile/
  )
  assert.equal(calls.at(-1).path.endsWith('_review_finish'), true)
  assert.deepEqual(calls.at(-1).payload.p_review, review)
})

test('a superseded database lease does not report a successful submission', async () => {
  const { worker } = fixture({ acceptResult: false })

  assert.equal(await worker.tick(), 'superseded')
})

test('specific missing evidence blocks and is kept separate from the work product', async () => {
  const { worker, calls } = fixture({
    output: JSON.stringify({ status: 'blocked', text: 'The signed scope lacks the delivery start date.' })
  })

  assert.equal(await worker.tick(), 'blocked')
  assert.equal(calls.at(-1).payload.p_output, null)
  assert.equal(calls.at(-1).payload.p_block_reason, 'missing_evidence')
  assert.equal(calls.at(-1).payload.p_missing_evidence, 'The signed scope lacks the delivery start date.')
})

test('malformed model output is never submitted as normal evidence', async () => {
  const { worker, calls } = fixture({ output: 'Unrelated plain text' })

  assert.equal(await worker.tick(), 'blocked')
  assert.equal(calls.at(-1).payload.p_output, null)
  assert.equal(calls.at(-1).payload.p_block_reason, 'output')
})
