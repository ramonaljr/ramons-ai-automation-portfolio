import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

function load(path, require) {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  })

  const mod = { exports: {} }

  new Function('exports', 'require', 'module', outputText)(mod.exports, require, mod)

  return mod.exports
}

const { runProblems, placeStates, countRoles, openLabel, ICON_NAMES } = load('src/lib/agent-run.ts')
const { placeAt, mapLines, mapHeight, ROW_HEIGHT, ROW_GAP, COL_WIDTH } = load('src/lib/run-map.ts')

const DIR = 'src/content/agent-runs'
const readRun = file => JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8'))
const files = readdirSync(DIR).filter(file => file.endsWith('.json'))
const published = files.map(readRun)

// The saved Sales run without its draft mark or its placeholder wording: a run the rules accept.
const run = JSON.parse(JSON.stringify({ ...readRun('sales.json'), draft: undefined }).replaceAll('Placeholder: ', ''))

const copy = change => {
  const next = structuredClone(run)

  change(next)

  return runProblems(next)
}

const refuses = (problem, change) => assert.ok(copy(change).includes(problem), `${problem}: ${copy(change)}`)
const place = (next, id) => next.places.find(item => item.id === id)

test('every run in the folder is listed on the page, under its file name', () => {
  const { RUNS } = load(`${DIR}/index.ts`, path => readRun(path.replace('./', '')))

  assert.deepEqual(RUNS.map(item => `${item.slug}.json`).sort(), [...files].sort())
})

// Fails on purpose until real runs replace the placeholders.
for (const item of published) {
  test(`the ${item.department} run is real, complete and safe to show`, () => assert.deepEqual(runProblems(item), []))
}

test('the rules accept a complete run', () => assert.deepEqual(runProblems(run), []))

test('a placeholder is refused', () => {
  refuses('This is a placeholder, not a real run', next => (next.draft = true))
})

test('more than eight places are refused', () => {
  refuses('The run has more than 8 places', next => next.places.push({ ...next.places[1], id: 'extra' }))
})

test('two places with one id are refused', () => {
  refuses('Two places share the id "lead"', next => (place(next, 'research').id = 'lead'))
})

test('a step that names no known place is refused', () => {
  refuses('Step 2 names an unknown place "nobody"', next => (next.steps[1].to = 'nobody'))
})

test('the first place must be the source', () => {
  refuses('The first place must be the source', next => next.places.reverse())
})

test('the run must start at the source', () => {
  refuses('The run must start at the source', next => next.steps.shift())
})

test('the run must end at an app', () => {
  refuses('The last step must end at an app', next => (place(next, 'gmail').kind = 'automation'))
})

test('every AI agent and automation takes part', () => {
  refuses('Price check never hands anything on', next => {
    next.steps = next.steps.filter(step => step.from !== 'price')
  })
})

test('a run that skips the person is refused', () => {
  refuses('The person must approve right before the last step', next => next.steps.splice(-2, 1))
  refuses('The person must approve right before the last step', next => (place(next, 'owner').kind = 'app'))
})

const passAll = next =>
  next.steps.forEach(step => {
    if (step.status === 'rejected') step.status = 'done'
    delete step.checks
  })

test('a run that must show a send-back is refused without one', () => {
  refuses('No hand-off was sent back', passAll)
})

test('a send-back is optional unless the run asks for it', () => {
  const problems = copy(next => {
    passAll(next)
    delete next.mustSendBack
  })

  assert.deepEqual(problems, [])
})

test('work that was sent back must be handed on again', () => {
  refuses('Work was sent back and never handed on again', next => {
    const sentBack = next.steps.findLastIndex(step => step.status === 'rejected')

    next.steps.splice(sentBack + 1, 1)
  })
})

test('a send-back with no failed check is refused', () => {
  refuses('A step was sent back without a failed check', next => {
    delete next.steps.find(step => step.status === 'rejected').checks
  })
})

test('a failed check on a step that went through is refused', () => {
  refuses('A step with a failed check is not marked as sent back', next => {
    next.steps.find(step => step.status === 'done' && step.checks?.length).checks[0].ok = false
  })
  assert.ok(
    runProblems({
      ...readRun('operations.json'),
      steps: readRun('operations.json').steps.map(step =>
        step.status === 'waiting' ? { ...step, checks: [{ label: 'Check failed early', ok: false }] } : step
      )
    }).includes('A step with a failed check is not marked as sent back')
  )
})

test('times that go backwards are refused', () => {
  refuses('The times go backwards', next => (next.steps[1].at = 999))
})

test('a run with a real email address is refused', () => {
  assert.deepEqual(
    copy(next => (next.reply.body += ' someone@gmail.com')),
    ['A real email address is in the run']
  )
})

test('the map marks who has the work now, and everything as done at the end', () => {
  const sentBack = run.steps.findIndex(step => step.status === 'rejected')

  assert.equal(placeStates(run, 0).lead, 'active')
  assert.equal(placeStates(run, sentBack)[run.steps[sentBack].from], 'done')
  assert.equal(placeStates(run, sentBack)[run.steps[sentBack].to], 'rejected')
  assert.equal(placeStates(run, run.steps.length - 2).owner, 'waiting')
  assert.ok(Object.values(placeStates(run, run.steps.length - 1)).every(state => state === 'done'))
})

test('every place has an icon the screen knows', () => {
  for (const item of published) for (const { icon } of item.places) assert.ok(ICON_NAMES.includes(icon), icon)
})

test('places run left to right on top, then right to left below', () => {
  assert.deepEqual(
    Array.from({ length: 8 }, (_, i) => Object.values(placeAt(i)).join()),
    ['1,1', '2,1', '3,1', '4,1', '4,2', '3,2', '2,2', '1,2']
  )
})

// Points along a path made of one M, then an H, a V or a C.
function sample(d) {
  const [x, y, ...rest] = d.match(/-?[\d.]+/g).map(Number)
  const kind = d.match(/[HVC]/)[0]
  const times = Array.from({ length: 201 }, (_, i) => i / 200)

  if (kind === 'H') return times.map(t => [x + (rest[0] - x) * t, y])
  if (kind === 'V') return times.map(t => [x, y + (rest[0] - y) * t])

  const [x1, y1, x2, y2, x3, y3] = rest
  const at = (t, a, b, c, e) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * e

  return times.map(t => [at(t, x, x1, x2, x3), at(t, y, y1, y2, y3)])
}

// Every possible pair on a full map, so a future run cannot find a bad one.
const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const everyPair = ids.flatMap((from, i) => ids.slice(i + 1).map(to => ({ from, to })))
const lines = mapLines(ids, everyPair)

test('no line runs behind a card', () => {
  const height = mapHeight(ids.length)

  for (const { ends, d } of lines) {
    for (const [x, y] of sample(d)) {
      const behind = ids.some((_, i) => {
        const { col, row } = placeAt(i)
        const left = (col - 1) * (COL_WIDTH + 5)
        const top = (row - 1) * (ROW_HEIGHT + ROW_GAP)

        return x > left + 0.01 && x < left + COL_WIDTH - 0.01 && y > top + 0.01 && y < top + ROW_HEIGHT - 0.01
      })

      assert.ok(!behind && x >= 0 && x <= 100 && y >= 0 && y <= height, `${ends} at ${x},${y}`)
    }
  }
})

test('no line lies on top of another', () => {
  // Lines may cross. Lying on top means many points in a row sit on the other line.
  const points = lines.map(line => sample(line.d))
  const near = ([x, y], other) => other.some(([a, b]) => Math.abs(x - a) < 0.4 && Math.abs(y - b) < 1.5)

  points.forEach((mine, i) =>
    points.forEach((theirs, j) => {
      if (i === j) return

      const shared = mine.filter(point => near(point, theirs)).length

      assert.ok(shared < mine.length / 4, `${lines[i].ends} lies on ${lines[j].ends}: ${shared}`)
    })
  )
})

test('every hand-off in every run has exactly one line', () => {
  for (const item of published) {
    const drawn = mapLines(
      item.places.map(({ id }) => id),
      item.steps
    ).map(line => [...line.ends].sort().join())

    assert.equal(new Set(drawn).size, drawn.length)
    for (const { from, to } of item.steps) assert.ok(drawn.includes([from, to].sort().join()), `${from} to ${to}`)
  }
})

test('roles are the AI and automation boxes of every department shown', () => {
  const sales = readRun('sales.json')
  const operations = readRun('operations.json')
  const finance = readRun('finance.json')
  const marketing = readRun('marketing.json')
  const customerCare = readRun('customer-care.json')

  assert.deepEqual(countRoles([sales]), { ai: 4, automation: 1 })
  assert.deepEqual(countRoles([operations]), { ai: 1, automation: 3 })
  assert.deepEqual(countRoles([finance]), { ai: 1, automation: 3 })
  assert.deepEqual(countRoles([marketing]), { ai: 2, automation: 1 })
  assert.deepEqual(countRoles([customerCare]), { ai: 2, automation: 2 })
  assert.deepEqual(countRoles([sales, operations, finance, marketing, customerCare]), { ai: 10, automation: 10 })
})

test('a department card is read out as one sentence', () => {
  assert.equal(
    openLabel(readRun('sales.json')),
    'Open Sales: quote request to approved reply, 4 AI agents, 1 automation'
  )
  assert.equal(
    openLabel(readRun('operations.json')),
    'Open Operations: accepted quote to booked job, 1 AI agent, 3 automations'
  )
})

test('every department has a card icon the screen knows', () => {
  for (const { icon, department } of published) assert.ok(ICON_NAMES.includes(icon), department)
})

test('only example.com addresses are allowed', () => {
  const problem = 'A real email address is in the run'

  for (const email of ['bob@notexample.com', 'bob@example.com.au', 'bob@example.company']) {
    refuses(problem, next => (next.reply.body += ` ${email}`))
  }

  for (const email of ['bob@example.com', 'bob@Mail.Example.com']) {
    assert.deepEqual(
      copy(next => (next.reply.body += ` ${email}`)),
      [],
      email
    )
  }
})

test('the last step must come from the person who approved', () => {
  refuses('The last step must come from the person who approved', next => (next.steps.at(-1).from = 'checker'))
})

test('only the last step reaches an app', () => {
  refuses('Only the last step can go to an app', next => (next.steps[0].to = 'gmail'))
})

test('placeholder wording is refused once a run is no longer a draft', () => {
  const problem = 'A run that is not a draft still says "Placeholder"'

  refuses(problem, next => (next.reply.body = 'Placeholder: Hi Dana.'))
  refuses(problem, next => (next.places[0].does = 'placeholder'))
  assert.ok(!runProblems(readRun('sales.json')).includes(problem))
})

test('an unknown kind or status is refused', () => {
  refuses('Lead has an unknown kind "robot"', next => (place(next, 'lead').kind = 'robot'))
  refuses('Step 1 has an unknown status "sent"', next => (next.steps[0].status = 'sent'))
})

test('a step from a box to itself is refused', () => {
  refuses('Step 2 goes from "lead" to itself', next => (next.steps[1].to = 'lead'))
})

test('the run date must be a real date', () => {
  for (const ranOn of ['2026-02-30', '2026-13-01', '28 December 2026', '2026-1-5', '']) {
    refuses('The run date is not a real YYYY-MM-DD date', next => (next.ranOn = ranOn))
  }
})

test('Sales has to show a send-back', () => assert.equal(readRun('sales.json').mustSendBack, true))
