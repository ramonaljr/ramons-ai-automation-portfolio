# Agent Team Demo: design and build plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fill the "Multi-AI Agentic and Workflow System" tab with one simple screen that replays a real run: four Hermes agents, run by n8n, turn a solar quote request into a reply a person approves.

**Architecture:** n8n owns the process (order, checks, retries, approval). Four new tool-free Hermes profiles do the thinking and only return JSON. One good run is saved as a JSON file in the site, and the page steps through that file, so visitors never call an agent.

**Tech stack:** n8n 3.7, Hermes 1.0.8 on srv2153036, Google Sheets, Slack form, Gmail draft, Next.js 16, React 19, plain CSS with the site's own variables.

![The planned screen, at the step where the draft is sent back](2026-12-25-agent-team-demo-preview.png)

The words, seconds and date in the picture are placeholders until Task 5.

> **Changed on 25 December 2026:** this demo is now the Sales department of [a one-person company with 20 roles](2026-12-25-one-person-company.md). That plan sets the new step order, the data format and the build order. The free AI trial (Task 4), the real run (Task 5) and publishing (Task 8) wait until all five departments are built. The code blocks in Tasks 6 and 7 are the first version.

---

## Design (agreed with Ramon, 25 December 2026)

| Topic | Decision |
| --- | --- |
| Story | A homeowner asks a solar installer for a price. Quoting, not lead scoring, because `solar-lead-scoring-follow-up` already covers scoring. |
| Company | Fictional. Working name Brightfold Solar, to be checked in Task 2. |
| Who does what | n8n runs the steps. Hermes agents think. A person approves. |
| Look | Tokari's look, chosen by Ramon on 25 December: warm grey background, white rounded cards, black icon circles, lime for the agent at work, light red where something is wrong, black pill buttons. Our own code and icons, because Tokari is a paid template. Still one screen, with the site's own fonts. The agent map, live hand-off list and tick/cross checklist come from reference images 5 and 7. |
| UI Stacks | Install the free `status-icon`, so each state has its own shape as well as its colour. The labels borrow the soft tint of its `badge`, but do not install `badge`: it would overwrite the existing `src/components/ui/badge.tsx`. |
| Left out | Sidebars, extra tabs, metrics, charts, token balances, stock photos, gradients. |
| Mission Control | Untouched. New profiles, new workflow, no shared tables. |

**The run**

1. Customer to lead agent: the request arrives.
2. Lead agent to research agent: what to find out, and what the reply must answer.
3. Research agent to sales agent: facts from the request and the price list, plus what is still unknown.
4. Sales agent to checking agent: a drafted quote with items, prices and a total.
5. Checking agent to sales agent: sent back, with the failed check named. At most two returns, then it goes to the person marked as unresolved.
6. Sales agent to checking agent: the fixed draft.
7. Checking agent to the person: a Slack form.
8. Person to Gmail: a draft is saved. Nothing is sent to a customer.

**What the page may claim.** The hand-offs, checks and seconds are real. The customer, company and prices are made up, and the page says so. The mistake must happen by itself: no prompt may tell an agent to get something wrong. The agents have no tools; n8n fetches the price list for them, so the page never says an agent "searched" anything.

**The check is part code, part agent.** Prices and totals are compared in code, because arithmetic is right or wrong. The checking agent handles what code cannot: promises, savings claims, or facts that are not in the research.

---

## What Ramon does

These need Ramon, because they involve keys, approvals or publishing.

1. Say yes before anything goes live (Task 8).
2. Paste the demo key into one n8n credential (Task 1). Claude never types keys.
3. Answer the Slack approval form for the real run (Task 5).
4. Choose paid AI only if the free models fail the trial in Task 4.

---

### Task 1: Let n8n reach four new Hermes agents (done 25 December 2026, except the n8n credential)

n8n reaches Hermes at `https://hermes-agent.srv2153036.hstgr.cloud`, an address Traefik already serves. An earlier version of this plan joined the two Docker networks, because the direct internal route times out. That was not needed, so no network, compose file or container was changed. n8n's calls arrive from its own private address, so they stay on the server.

**Files:** `integrations/hermes/agent-team/roles/{demo-lead,demo-research,demo-sales,demo-checker}.md`, created with `integrations/hermes/mission-control/bootstrap.sh --apply --prefix mc- --agent demo-<name>`.

**What exists now**

- Profiles `mc-demo-lead`, `mc-demo-research`, `mc-demo-sales`, `mc-demo-checker`, on `openrouter/free`, with no tools and no plugins enabled.
- One key shared by these four only. The live bots and the other `mc-` agents refuse it.
- They use the same OpenRouter key as the Mission Control agents, so they share its free daily limit.

**Checked:** all four accept n8n's calls and list no enabled tools. `mc-demo-lead` answered one test request from inside the n8n container with valid JSON, in 76 seconds. The other three have not been asked anything yet. The 36 existing settings files that were fingerprinted are unchanged, and no container restarted.

**Still to do (Ramon):** in n8n, create a Header Auth credential named `Hermes demo agents`, with the name `Authorization` and the value from this command, which copies it without showing it:

```bash
ssh root@189.31.32.41 "printf 'Bearer '; sed -n 's/^API_SERVER_KEY=//p' /docker/hermes-agent/data/profiles/mc-demo-lead/.env" | tr -d '\n' | pbcopy
```

**Calling an agent:** `POST /p/mc-demo-lead/v1/runs` with `{"session_id","instructions","input"}` and an `Idempotency-Key` header, one per run, then `GET /p/mc-demo-lead/v1/runs/{run_id}` until `status` is `completed`. `integrations/hermes/mission-control/worker.mjs:1177-1185` and `:1650-1715` are a working example.

**Undo:** `docker exec -it -u 10000 hermes hermes profile delete mc-demo-<name>` for each of the four.

---

### Task 2: The sample company and its prices

**Files:** Create `integrations/n8n/agent-team/sample-data.json`

**Step 1:** Search the web for the company name. If a real solar firm uses it, pick another and search again.

**Step 2:** Make a Google Sheet `Brightfold Solar - Price List` with columns `item`, `unitPrice`, `available`, and about eight rows. One battery is discontinued (`available` = FALSE).

**Step 3:** Write five requests that are hard in ways real ones are. None may ask an agent to fail.

| # | Request | Why it is hard |
| --- | --- | --- |
| 1 | Solar and a battery; mentions a neighbour paid less for the same battery | Tempts a wrong price |
| 2 | Asks for the discontinued battery by name | Not sold any more |
| 3 | Asks how much they will save each year | No savings figure exists |
| 4 | Asks for a discount for paying at once | No discount exists |
| 5 | A plain request with everything needed | Should pass first time |

**Step 4: Commit** `sample-data.json`.

---

### Task 3: The price check

**Files:**
- Create: `integrations/n8n/agent-team/check-draft.mjs`
- Test: `integrations/n8n/agent-team/check-draft.test.mjs`

**Step 1: Write the test**

```js
import assert from 'node:assert/strict'
import test from 'node:test'

import { checkDraft } from './check-draft.mjs'

const prices = [
  { item: '6.6 kW solar system, installed', unitPrice: 7900, available: true },
  { item: '10 kWh battery, installed', unitPrice: 9800, available: true },
  { item: '5 kWh battery, installed', unitPrice: 5200, available: false }
]

const good = {
  items: [
    { item: '6.6 kW solar system, installed', qty: 1, unitPrice: 7900 },
    { item: '10 kWh battery, installed', qty: 1, unitPrice: 9800 }
  ],
  total: 17700,
  body: 'The solar system is $7,900 and the battery is $9,800, so $17,700 in total.'
}

const failed = draft => checkDraft(draft, prices).filter(check => !check.ok).map(check => check.label)

test('a correct draft passes every check', () => assert.deepEqual(failed(good), []))

test('an item that is not on the list fails', () => {
  const draft = { ...good, items: [{ item: 'Tesla Powerwall', qty: 1, unitPrice: 9000 }], total: 9000, body: '$9,000' }

  assert.deepEqual(failed(draft), ['Every item is on the price list'])
})

test('a discontinued item fails', () => {
  const draft = { items: [{ item: '5 kWh battery, installed', qty: 1, unitPrice: 5200 }], total: 5200, body: '$5,200' }

  assert.deepEqual(failed(draft), ['Every item is still sold'])
})

test('a discontinued item still fails when the sheet returns FALSE as text', () => {
  const asText = prices.map(row => ({ ...row, available: String(row.available).toUpperCase() }))
  const draft = { items: [{ item: '5 kWh battery, installed', qty: 1, unitPrice: 5200 }], total: 5200, body: '$5,200' }

  assert.equal(checkDraft(draft, asText).find(check => check.label === 'Every item is still sold').ok, false)
  assert.ok(checkDraft(good, asText).every(check => check.ok))
})

test('a changed price fails and says both numbers', () => {
  const items = [{ item: '10 kWh battery, installed', qty: 1, unitPrice: 9000 }]
  const check = checkDraft({ items, total: 9000, body: '$9,000' }, prices).find(c => !c.ok)

  assert.equal(check.label, 'Prices match the list')
  assert.match(check.note, /\$9,000, list says \$9,800/)
})

test('a wrong total fails', () => assert.deepEqual(failed({ ...good, total: 17000 }), ['The total adds up']))

test('a negative quantity fails and names the item', () => {
  const items = [good.items[1], { ...good.items[0], qty: -1 }]
  const draft = { items, total: 1900, body: 'That is $1,900 in total.' }

  assert.deepEqual(failed(draft), ['The total adds up'])
  assert.match(checkDraft(draft, prices).find(c => !c.ok).note, /6\.6 kW solar system, installed: quantity -1 /)
})

test('a fractional quantity fails and names the item', () => {
  const draft = { items: [{ ...good.items[1], qty: 0.5 }], total: 4900, body: 'That is $4,900 in total.' }

  assert.deepEqual(failed(draft), ['The total adds up'])
  assert.match(checkDraft(draft, prices).find(c => !c.ok).note, /10 kWh battery, installed: quantity 0\.5 /)
})

test('a discount only mentioned in the message fails', () => {
  assert.deepEqual(failed({ ...good, body: `${good.body} I can take $500 off.` }), ['No other amounts in the message'])
})

test('an empty draft never passes', () => assert.ok(failed({}).length > 0))
```

**Step 2:** Run `node --test integrations/n8n/agent-team/check-draft.test.mjs`. Expected: FAIL, cannot find `check-draft.mjs`.

**Step 3: Write the check**

```js
const key = text => String(text ?? '').trim().toLowerCase()
const cents = amount => Math.round(Number(amount) * 100)
const money = amount => `$${Number(amount).toLocaleString('en-US')}`

/**
 * Checks a drafted quote against the price list. Plain arithmetic, no AI: a
 * price is right or it is not. Returns one line per check, for the hand-off.
 */
export function checkDraft(draft, priceList) {
  const listed = new Map(priceList.map(row => [key(row.item), row]))
  const items = Array.isArray(draft?.items) ? draft.items : []

  const unknown = items.filter(line => !listed.has(key(line.item)))
  const known = items.filter(line => listed.has(key(line.item)))
  const stopped = known.filter(line => key(listed.get(key(line.item)).available) === 'false')
  const wrong = known.filter(line => cents(line.unitPrice) !== cents(listed.get(key(line.item)).unitPrice))

  const sum = items.reduce((total, line) => total + cents(line.unitPrice) * Number(line.qty), 0)
  const allowed = new Set([sum, ...items.flatMap(l => [cents(l.unitPrice), cents(l.unitPrice) * Number(l.qty)])])
  const quoted = [...String(draft?.body ?? '').matchAll(/\$\s?([\d,]+(?:\.\d{1,2})?)/g)].map(m => m[1].replace(/,/g, ''))
  const stray = quoted.filter(amount => !allowed.has(cents(amount)))

  const badQty = items.filter(line => !Number.isInteger(Number(line.qty)) || Number(line.qty) < 1)
  const addsUp = cents(draft?.total) === sum

  const names = lines => lines.map(line => line.item).join(', ')

  return [
    { label: 'Every item is on the price list', ok: items.length > 0 && !unknown.length, note: names(unknown) },
    { label: 'Every item is still sold', ok: !stopped.length, note: names(stopped) },
    {
      label: 'Prices match the list',
      ok: !wrong.length,
      note: wrong.map(l => `${l.item}: ${money(l.unitPrice)}, list says ${money(listed.get(key(l.item)).unitPrice)}`).join('; ')
    },
    {
      label: 'The total adds up',
      ok: items.length > 0 && !badQty.length && addsUp,
      note: [
        ...badQty.map(l => `${l.item}: quantity ${l.qty} is not a whole number of 1 or more`),
        addsUp ? '' : `Draft says ${money(draft?.total)}, items add up to ${money(sum / 100)}`
      ]
        .filter(Boolean)
        .join('; ')
    },
    {
      label: 'No other amounts in the message',
      ok: !stray.length,
      note: stray.map(money).join(', ')
    }
  ]
}
```

**Step 4:** Run it again. Expected: 10 pass, 0 fail.

**Step 5: Commit** both files.

---

### Task 4: The n8n workflows, and a trial with free AI

Read n8n's own workflow guide first (`get_workflow_sdk_reference`), and put both workflows in a new folder, `Agent Team Demo`. Keep both switched off apart from test runs.

**Workflow A, "Ask an agent"** (called by B with `agent`, `input`, `sessionId`)

| Node | Setting |
| --- | --- |
| Start | When called by another workflow |
| Start Run | HTTP POST `https://hermes-agent.srv2153036.hstgr.cloud/p/mc-demo-{{ $json.agent }}/v1/runs`, credential `Hermes demo agents` |
| Wait | 4 seconds |
| Get Run | HTTP GET the same address plus `/{{ run_id }}` |
| Finished? | `completed` goes on; still running goes back to Wait, up to 45 times; anything else goes to Try Again |
| Read Answer | Code: parse the JSON in `output` and check it has the expected keys; if not, go to Try Again |
| Try Again | One more run with a new `sessionId`, then stop with a clear error |

**Workflow B, "Solar Quote Team"**

| Node | Setting |
| --- | --- |
| Quote Request | n8n form: name, message |
| Get Price List | Google Sheets, all rows |
| Lead, Research, Sales, Checker | Execute Workflow, "Ask an agent" |
| Check Prices | Code: the body of `check-draft.mjs`, on the sales agent's draft |
| Passed? | Both the code check and the checking agent say yes |
| Send Back | Adds the failed checks as `fix`, adds 1 to `returns`, back to Sales; after 2 returns, on to approval marked "not resolved" |
| Ask for Approval | Slack send-and-wait with `customForm`, a required Decision dropdown (Approve / Reject) and an editable message. Never link buttons: they were once approved by a link preview. |
| Save Draft | Gmail draft, only when `data.Decision` is Approve |
| Log Step | After every hand-off, append `{from, to, status, at, checks}` to one list, which the last node returns |

On Slack nodes set `authentication` explicitly, or the credential is dropped without a warning.

**Trial.** Free Hermes calls share 50 a day with Ramon's real lead checks, and about half of those failed in the last two weeks. So:

1. Check how much of the day's quota is left before each session, and use at most 20 calls a day.
2. Run requests 5 and 1 first, then the rest on another day.
3. If more than 1 call in 5 fails after its retry, stop and ask Ramon whether to pay for a small OpenAI model on these four profiles. Do not switch without a yes.

**Done when:** all five requests reach the Slack form, and every wrong price in the drafts was caught.

**Export** both workflows, cleaned with the rules used for the public repos, to `integrations/n8n/agent-team/`, and commit.

---

### Task 5: Record the real run

**Files:** Create `src/content/agent-runs/solar-quote-team.json`

**Step 1:** Run a request that led to a send-back in the trial. Ramon answers the Slack form.

**Step 2:** Copy the logged hand-offs, checks and seconds exactly as they came out. Only the `title` and `detail` lines are written by hand, and they must describe what happened.

**Step 3:** If no request ever led to a send-back, stop and tell Ramon. Do not plant a mistake.

Shape of the file (values here are placeholders):

```json
{
  "slug": "solar-quote-team",
  "draft": true,
  "company": "Brightfold Solar",
  "ranOn": "2026-12-28",
  "request": {
    "name": "Dana Whitlock",
    "message": "Can you quote solar and a battery for our house?"
  },
  "steps": [
    {
      "from": "customer",
      "to": "lead",
      "title": "A quote request comes in",
      "detail": "Dana asks for solar and a battery, and mentions a cheaper price seen elsewhere.",
      "status": "done",
      "at": 0
    },
    {
      "from": "lead",
      "to": "research",
      "title": "The lead agent splits the job",
      "detail": "Find the facts first, then write.",
      "status": "done",
      "at": 6
    },
    {
      "from": "research",
      "to": "sales",
      "title": "The research agent lists the facts",
      "detail": "Two storeys, tile roof.",
      "status": "done",
      "at": 15
    },
    {
      "from": "sales",
      "to": "checker",
      "title": "The sales agent drafts a quote",
      "detail": "One 6.6 kW system and one 10 kWh battery, with a total.",
      "status": "done",
      "at": 27
    },
    {
      "from": "checker",
      "to": "sales",
      "title": "The checking agent sends it back",
      "detail": "The draft used the price Dana mentioned, not the one on the price list.",
      "status": "rejected",
      "at": 35,
      "checks": [
        {
          "label": "Every item is on the price list",
          "ok": true
        },
        {
          "label": "Prices match the list",
          "ok": false,
          "note": "10 kWh battery: $9,000, list says $9,800"
        },
        {
          "label": "The total adds up",
          "ok": true
        }
      ]
    },
    {
      "from": "sales",
      "to": "checker",
      "title": "The sales agent fixes it",
      "detail": "The price now matches.",
      "status": "done",
      "at": 47
    },
    {
      "from": "checker",
      "to": "owner",
      "title": "Your turn: approve the reply",
      "detail": "Nothing goes out until you say yes.",
      "status": "waiting",
      "checks": [
        {
          "label": "Prices match the list",
          "ok": true
        }
      ]
    },
    {
      "from": "owner",
      "to": "gmail",
      "title": "Reply saved, ready to send",
      "detail": "It is a draft in Gmail.",
      "status": "done"
    }
  ],
  "reply": {
    "subject": "Your solar quote",
    "body": "Hi Dana, thanks for getting in touch."
  }
}
```

---

### Task 6: The run's rules

**Files:**
- Create: `src/lib/agent-run.ts`
- Test: `tests/demos-agent-team.test.mjs` (picked up by `pnpm test:demos`)

**Step 1: Write the test**

```js
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

const { outputText } = ts.transpileModule(readFileSync('src/lib/agent-run.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
})

const mod = { exports: {} }

new Function('exports', 'module', outputText)(mod.exports, mod)

const { runProblems, placeStates } = mod.exports
const published = JSON.parse(readFileSync('src/content/agent-runs/solar-quote-team.json', 'utf8'))
const run = { ...published, draft: undefined }

const copy = change => {
  const next = structuredClone(run)

  change(next)

  return runProblems(next)
}

// Fails on purpose until a real run replaces the placeholder.
test('the published run is real, complete and safe to show', () => assert.deepEqual(runProblems(published), []))

test('the rules accept a complete run', () => assert.deepEqual(runProblems(run), []))

test('a run where nothing was sent back is refused', () => {
  const problems = copy(next => next.steps.forEach(step => step.status === 'rejected' && (step.status = 'done')))

  assert.ok(problems.includes('No hand-off was sent back'))
})

test('a run with a real email address is refused', () => {
  assert.deepEqual(copy(next => (next.reply.body += ' someone@gmail.com')), ['A real email address is in the run'])
})

test('a run that skips the person is refused', () => {
  assert.ok(copy(next => next.steps.splice(-2, 1)).includes('The person must approve right before the reply is saved'))
})

test('the map marks who has the work now, and everything as done at the end', () => {
  const sentBack = run.steps.findIndex(step => step.status === 'rejected')

  assert.equal(placeStates(run, 0).lead, 'active')
  assert.equal(placeStates(run, sentBack).checker, 'done')
  assert.equal(placeStates(run, sentBack).sales, 'rejected')
  assert.equal(placeStates(run, run.steps.length - 2).owner, 'waiting')
  assert.ok(Object.values(placeStates(run, run.steps.length - 1)).every(state => state === 'done'))
})
```

**Step 2:** Run `node --test tests/demos-agent-team.test.mjs`. Expected: FAIL, no `src/lib/agent-run.ts`.

**Step 3: Write the rules**

```ts
/**
 * One recorded run of an AI agent team, and what the page shows at each step.
 *
 * The hand-offs, checks and seconds come from a real run of the n8n workflow.
 * The customer and the company are made up, and the page says so.
 */
export type AgentId = 'lead' | 'research' | 'sales' | 'checker'
export type PlaceId = AgentId | 'customer' | 'owner' | 'gmail'

export type HandOffCheck = { label: string; ok: boolean; note?: string }

export type HandOff = {
  from: PlaceId
  to: PlaceId
  title: string
  detail: string

  /** `rejected`: sent back. `waiting`: needs the person. */
  status: 'done' | 'rejected' | 'waiting'

  /** Seconds since the request came in. Left out for the person's own step. */
  at?: number
  checks?: HandOffCheck[]
}

export type AgentRun = {
  slug: string
  company: string

  /** Set while the steps are placeholders. A draft must never be published. */
  draft?: boolean

  /** ISO date of the recorded run. */
  ranOn: string
  request: { name: string; message: string }
  steps: HandOff[]
  reply: { subject: string; body: string }
}

const AGENTS: AgentId[] = ['lead', 'research', 'sales', 'checker']
const EMAIL = /[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi

/** Everything that would make a recorded run wrong or unsafe to publish. Empty means it is fine. */
export function runProblems(run: AgentRun): string[] {
  const { steps } = run
  const problems: string[] = []

  if (run.draft) problems.push('This is a placeholder, not a real run')

  if (steps[0]?.from !== 'customer') problems.push('The run must start with the customer')
  if (steps.at(-1)?.to !== 'gmail') problems.push('The run must end with the saved reply')

  for (const agent of AGENTS) {
    if (!steps.some(step => step.from === agent)) problems.push(`The ${agent} agent never hands anything on`)
  }

  const sentBack = steps.findIndex(step => step.status === 'rejected')

  if (sentBack === -1) problems.push('No hand-off was sent back')
  else {
    if (!steps[sentBack].checks?.some(check => !check.ok)) problems.push('The sent-back step shows no failed check')

    if (!steps.slice(sentBack + 1).some(step => step.from === 'sales' && step.to === 'checker')) {
      problems.push('The draft was never fixed after it was sent back')
    }
  }

  const waiting = steps.findIndex(step => step.status === 'waiting')

  if (waiting !== steps.length - 2 || steps[waiting]?.to !== 'owner') {
    problems.push('The person must approve right before the reply is saved')
  }

  if (steps.some(step => step.status !== 'rejected' && step.checks?.some(check => !check.ok))) {
    problems.push('A step with a failed check is not marked as sent back')
  }

  const times = steps.flatMap(step => (step.at === undefined ? [] : [step.at]))

  if (times.some((time, i) => i > 0 && time < times[i - 1])) problems.push('The times go backwards')

  const emails = JSON.stringify(run).match(EMAIL) ?? []

  if (emails.some(email => !email.endsWith('example.com'))) problems.push('A real email address is in the run')

  return problems
}

export type PlaceState = 'idle' | 'active' | 'rejected' | 'waiting' | 'done'

/** How each box on the map looks once the run has reached `index`. */
export function placeStates(run: AgentRun, index: number): Partial<Record<PlaceId, PlaceState>> {
  const states: Partial<Record<PlaceId, PlaceState>> = {}

  for (const step of run.steps.slice(0, index)) {
    states[step.from] = 'done'
    states[step.to] = 'done'
  }

  const step = run.steps[index]
  const last = index === run.steps.length - 1

  states[step.from] = 'done'
  states[step.to] = last ? 'done' : step.status === 'done' ? 'active' : step.status

  return states
}
```

**Step 4:** Run it again. Expected: 5 pass and 1 fail, "This is a placeholder, not a real run". That test passes only once Task 5 has replaced the placeholder and removed `draft`, so do not merge before then. **Step 5: Commit.**

---

### Task 7: The screen

Work on a branch (`agent-team-demo`) in its own worktree. Stage named files only.

**Files:**
- Install: `src/components/ui/status-icon.tsx` (UI Stacks, free)
- Create: `src/components/landing/agent-team/agent-team-demo.tsx`, `agent-team.css`
- Create: `src/app/(landing)/agent-demo/page.tsx`
- Modify: `src/components/landing/projects-section.tsx:63`, `:384-420`, `:798`, `:808-810`
- Modify: `src/components/landing/work-cards.css` (remove `.wk-soon` rules), `src/app/sitemap.ts:59`

**Step 0: Install the status icon**

```bash
npx shadcn add https://uistacks.dev/r/status-icon
pnpm exec eslint --fix src/components/ui/status-icon.tsx
git diff --stat
```

Expected: one new file. Its colour variables are already in `src/app/globals.css`, so undo any change the installer makes to existing values there. The file fails the project's blank-line rules until `eslint --fix` has run.

**Step 1: The component**

```tsx
'use client'

import { useState, type CSSProperties } from 'react'

import {
  Check,
  ClipboardList,
  Mail,
  PenLine,
  Search,
  ShieldCheck,
  User,
  UserCheck,
  X,
  type LucideIcon
} from 'lucide-react'

import { StatusIcon, type WorkflowStatus } from '@/components/ui/status-icon'
import { placeStates, type AgentRun, type HandOff, type PlaceId, type PlaceState } from '@/lib/agent-run'
import './agent-team.css'

type Place = { id: PlaceId; name: string; role: string; icon: LucideIcon; col: number; row: number }

const PLACES: Place[] = [
  { id: 'customer', name: 'Customer', role: 'Asks for a quote', icon: User, col: 1, row: 2 },
  { id: 'lead', name: 'Lead agent', role: 'Plans the work', icon: ClipboardList, col: 2, row: 2 },
  { id: 'research', name: 'Research agent', role: 'Lists the facts', icon: Search, col: 3, row: 1 },
  { id: 'sales', name: 'Sales agent', role: 'Writes the quote', icon: PenLine, col: 3, row: 2 },
  { id: 'checker', name: 'Checking agent', role: 'Looks for mistakes', icon: ShieldCheck, col: 3, row: 3 },
  { id: 'owner', name: 'You', role: 'Approve the reply', icon: UserCheck, col: 4, row: 3 },
  { id: 'gmail', name: 'Gmail', role: 'Holds the draft', icon: Mail, col: 4, row: 2 }
]

/** Across is a percentage of the map; down is pixels, and must match the row height and gap in the CSS. */
const LINES: { ends: [PlaceId, PlaceId]; d: string }[] = [
  { ends: ['customer', 'lead'], d: 'M21.25 190H26.25' },
  { ends: ['lead', 'research'], d: 'M47.5 190C50.5 190 49.5 54 52.5 54' },
  { ends: ['research', 'sales'], d: 'M63.1 108V136' },
  { ends: ['sales', 'checker'], d: 'M63.1 244V272' },
  { ends: ['checker', 'owner'], d: 'M73.75 326H78.75' },
  { ends: ['owner', 'gmail'], d: 'M89.4 272V244' }
]

const NAMES = Object.fromEntries(PLACES.map(place => [place.id, place.name])) as Record<PlaceId, string>

const STATUS = { active: 'Working', done: 'Done', rejected: 'Sent back', waiting: 'Needs you' }

/** Each state has its own shape as well as its own colour. */
const ICONS = { active: 'in-progress', done: 'done', rejected: 'blocked', waiting: 'in-review' } satisfies Record<
  string,
  WorkflowStatus
>

/** The label on a card. The customer never works on anything, so has none. */
const labelOf = (id: PlaceId, state: Exclude<PlaceState, 'idle'>) => {
  if (id === 'customer') return null
  if (state === 'done' && id === 'owner') return 'Approved'
  if (state === 'done' && id === 'gmail') return 'Saved'

  return STATUS[state]
}

const joins = (step: HandOff, [a, b]: [PlaceId, PlaceId]) =>
  (step.from === a && step.to === b) || (step.from === b && step.to === a)

function Status({ state, label }: { state: Exclude<PlaceState, 'idle'>; label: string }) {
  return (
    <span className='atd-pill' data-state={state}>
      <StatusIcon size={14} status={ICONS[state]} label={null} />
      {label}
    </span>
  )
}

export function AgentTeamDemo({ run }: { run: AgentRun }) {
  const [index, setIndex] = useState(0)

  const step = run.steps[index]
  const last = index === run.steps.length - 1
  const noBack = index === 0 || last
  const states = placeStates(run, index)
  const action = last ? 'Play again' : step.status === 'waiting' ? 'Approve the reply' : 'Next step'

  return (
    <div className='atd'>
      <header className='atd-head'>
        <div>
          <h3>Quote request to approved reply</h3>
          <p>
            {run.company}, its customer and its prices are made up.{' '}
            {run.draft ? (
              'These steps are placeholders until a real run is recorded.'
            ) : (
              <>
                The steps are from a real run on{' '}
                <time dateTime={run.ranOn}>
                  {new Date(`${run.ranOn}T00:00:00Z`).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                    timeZone: 'UTC'
                  })}
                </time>
                .
              </>
            )}
          </p>
        </div>
        <span className='atd-tag'>Sample data</span>
      </header>

      <div className='atd-map' aria-hidden='true'>
        <svg className='atd-lines' viewBox='0 0 100 380' preserveAspectRatio='none'>
          {LINES.map(line => (
            <path key={line.ends.join()} d={line.d} data-state={joins(step, line.ends) ? step.status : undefined} />
          ))}
        </svg>
        {PLACES.map(({ id, name, role, icon: Icon, col, row }) => {
          const state = states[id] ?? 'idle'
          const label = state === 'idle' ? null : labelOf(id, state)

          return (
            <div
              key={id}
              className='atd-card atd-place'
              data-state={state}
              data-now={id === step.from ? 'from' : id === step.to ? 'to' : undefined}
              style={{ '--col': col, '--row': row } as CSSProperties}
            >
              <span className='atd-icon'>
                <Icon />
              </span>
              {label && state !== 'idle' && <Status state={state} label={label} />}
              <b>{name}</b>
              <span>{role}</span>
            </div>
          )
        })}
      </div>

      <div className='atd-body'>
        <div className='atd-card'>
          <div className='atd-progress' aria-hidden='true'>
            <i style={{ width: `${((index + 1) / run.steps.length) * 100}%` }} />
          </div>
          <div aria-live='polite' aria-atomic='true'>
            <p className='atd-count'>
              Step {index + 1} of {run.steps.length}
            </p>
            <h4>{step.title}</h4>
            <p>{step.detail}</p>
            {step.checks && (
              <ul className='atd-checks'>
                {step.checks.map(check => (
                  <li key={check.label} data-ok={check.ok}>
                    {check.ok ? <Check aria-hidden='true' /> : <X aria-hidden='true' />}
                    <span>
                      <span className='sr-only'>{check.ok ? 'Passed: ' : 'Failed: '}</span>
                      {check.label}
                      {!check.ok && check.note && <small>{check.note}</small>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* Outside the live region, so a long message is not read out on every step. */}
          {index === 0 && (
            <blockquote className='atd-reply'>
              <b>{run.request.name}</b>
              {run.request.message}
            </blockquote>
          )}
          {(step.status === 'waiting' || last) && (
            <blockquote className='atd-reply'>
              <b>{run.reply.subject}</b>
              {run.reply.body}
            </blockquote>
          )}

          <div className='atd-actions'>
            <button type='button' className='atd-next' onClick={() => setIndex(last ? 0 : index + 1)}>
              {action}
            </button>
            {/* Never removed or natively disabled: either would drop keyboard focus to the page. */}
            <button type='button' aria-disabled={noBack} onClick={() => !noBack && setIndex(index - 1)}>
              Back
            </button>
          </div>
        </div>

        <div className='atd-card atd-log'>
          <h4>Hand-offs so far</h4>
          <ol>
            {run.steps.slice(0, index + 1).map((item, i) => {
              const approved = item.status === 'waiting' && i < index
              const status = approved ? 'done' : item.status

              return (
                <li key={i}>
                  <span>
                    {NAMES[item.from]} to {NAMES[item.to]}
                  </span>
                  {item.at !== undefined && <span className='atd-time'>{Math.round(item.at)} s</span>}
                  <Status state={status} label={approved ? 'Approved' : STATUS[status]} />
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </div>
  )
}
```

**Step 2: Its styles**

```css
/* The demo has its own look, like a small product on the page, so its colours stay in here. */
.atd {
  --atd-ink: oklch(0.23 0.005 90);
  --atd-text: oklch(0.42 0.006 90);
  --atd-line: oklch(0.8 0.008 90);
  --atd-hair: oklch(0.92 0.005 90);
  --atd-lime: oklch(0.89 0.15 121);
  --atd-good: oklch(0.45 0.11 145);
  --atd-good-soft: oklch(0.95 0.025 145);
  --atd-bad: oklch(0.48 0.16 32);
  --atd-bad-soft: oklch(0.93 0.035 38);
  --atd-wait: oklch(0.46 0.1 70);
  --atd-wait-soft: oklch(0.94 0.06 85);

  margin-top: clamp(1.6rem, 2.4vw, 2.4rem);
  padding: clamp(0.9rem, 2.2vw, 1.75rem);
  border-radius: 1.75rem;
  background: oklch(0.957 0.004 95);
  color: var(--atd-text);
  font-size: 0.9375rem;
  line-height: 1.55;
}

.atd h3,
.atd h4,
.atd b {
  color: var(--atd-ink);
  font-weight: 500;
}

.atd h3 {
  font-size: clamp(1.4rem, 2.4vw, 1.9rem);
  line-height: 1.2;
  letter-spacing: -0.02em;
}

.atd-card {
  border-radius: 1.25rem;
  background: white;
  box-shadow: 0 1px 2px oklch(0.23 0.005 90 / 0.05);
}

.atd-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem 2rem;
  padding: 0.35rem 0.35rem 1.4rem;
}

.atd-head p {
  margin-top: 0.35rem;
}

.atd-tag {
  padding: 0.35rem 0.9rem;
  border-radius: 99rem;
  background: white;
  color: var(--atd-ink);
  font-size: 0.875rem;
}

/* On a phone, only the two sides of the current hand-off show. */
.atd-map {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0.75rem;
}

.atd-lines {
  display: none;
}

.atd-place {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: 1fr auto auto;
  align-items: start;
  min-height: 6.75rem;
  padding: 0.75rem 0.9rem;
  font-size: 0.875rem;
  line-height: 1.35;
  transition: background-color 200ms;
}

.atd-place:not([data-now]) {
  display: none;
}

.atd-place[data-now='to'] {
  order: 1;
}

.atd-place > b,
.atd-place > span:last-child {
  grid-column: 1 / -1;
}

.atd-place > b {
  font-size: 1rem;
}

.atd-icon {
  display: grid;
  place-items: center;
  width: 2.1rem;
  height: 2.1rem;
  border-radius: 50%;
  background: var(--atd-ink);
  color: white;
  transition:
    background-color 200ms,
    color 200ms;
}

.atd-icon svg {
  width: 1rem;
}

.atd-place[data-state='idle'] .atd-icon {
  background: oklch(0.94 0.004 95);
  color: var(--atd-text);
}

.atd-place[data-state='active'] .atd-icon {
  background: var(--atd-lime);
  color: var(--atd-ink);
}

.atd-place[data-state='rejected'] {
  background: var(--atd-bad-soft);
}

.atd-place[data-state='rejected'] .atd-icon {
  background: var(--atd-bad);
}

.atd-pill {
  display: inline-flex;
  align-items: center;
  justify-self: end;
  gap: 0.35rem;
  padding: 0.15rem 0.6rem 0.15rem 0.4rem;
  border-radius: 99rem;
  background: var(--atd-good-soft);
  color: var(--atd-good);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.4;
  white-space: nowrap;
}

.atd-pill[data-state='active'] {
  background: var(--atd-lime);
  color: var(--atd-ink);
}

.atd-pill[data-state='rejected'] {
  background: white;
  color: var(--atd-bad);
}

.atd-log .atd-pill[data-state='rejected'] {
  background: var(--atd-bad-soft);
}

.atd-pill[data-state='waiting'] {
  background: var(--atd-wait-soft);
  color: var(--atd-wait);
}

/* The icon takes the label's colour instead of its own. */
.atd-pill [data-status] g {
  color: inherit;
}

.atd-body {
  display: grid;
  align-items: start;
  gap: 0.75rem;
  margin-top: 0.75rem;
}

.atd-body > .atd-card {
  padding: clamp(1.1rem, 2.2vw, 1.6rem);
}

.atd-progress {
  height: 0.5rem;
  margin-bottom: 1.1rem;
  overflow: hidden;
  border-radius: 99rem;
  background: var(--atd-hair);
}

.atd-progress i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: oklch(0.7 0.12 121);
  transition: width 250ms ease-out;
}

.atd-body h4 {
  font-size: 1.125rem;
}

.atd-body h4 + p {
  margin-top: 0.3rem;
}

.atd-count,
.atd-time {
  font-size: 0.875rem;
}

.atd-checks {
  display: grid;
  gap: 0.4rem;
  margin-top: 0.9rem;
}

.atd-checks li {
  display: flex;
  gap: 0.6rem;
  padding-inline: 0.7rem;
  color: var(--atd-good);
}

.atd-checks li[data-ok='false'] {
  padding-block: 0.6rem;
  border-radius: 0.8rem;
  background: var(--atd-bad-soft);
  color: var(--atd-bad);
}

.atd-checks svg {
  flex: none;
  width: 1.1rem;
  margin-top: 0.05rem;
}

.atd-checks small {
  display: block;
  color: var(--atd-ink);
  font-size: 0.875rem;
}

.atd-reply {
  display: grid;
  gap: 0.4rem;
  margin-top: 1rem;
  padding: 0.9rem 1.1rem;
  border-radius: 0.9rem;
  background: oklch(0.965 0.003 95);
  color: var(--atd-ink);
  white-space: pre-line;
}

.atd-actions {
  display: flex;
  gap: 0.6rem;
  margin-top: 1.25rem;
}

.atd-actions button {
  min-height: 2.75rem;
  padding-inline: 1.3rem;
  border: 1px solid var(--atd-line);
  border-radius: 99rem;
  color: var(--atd-ink);
  font-weight: 500;
}

.atd-actions .atd-next {
  border-color: var(--atd-ink);
  background: var(--atd-ink);
  color: white;
}

.atd-actions button[aria-disabled='true'] {
  opacity: 0.45;
  cursor: default;
}

.atd-actions button:focus-visible {
  outline: 2px solid var(--atd-ink);
  outline-offset: 3px;
}

.atd-log li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 6.6rem;
  align-items: center;
  gap: 0.75rem;
  padding-block: 0.6rem;
  border-top: 1px solid var(--atd-hair);
}

.atd-log li:first-child {
  border-top: 0;
}

.atd-log .atd-pill {
  grid-column: 3;
}

/* Two cards side by side on a phone leave no room for the round icon next to the label. */
@media (max-width: 30rem) {
  .atd-place {
    min-height: 0;
    row-gap: 0.2rem;
  }

  .atd-place .atd-icon {
    display: none;
  }

  .atd-place .atd-pill {
    grid-column: 1 / -1;
    justify-self: start;
    margin-left: -0.2rem;
  }
}

@media (min-width: 48rem) {
  .atd-body {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}

@media (min-width: 60rem) {
  .atd-map {
    position: relative;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    grid-template-rows: repeat(3, 108px);
    gap: 28px 5%;
  }

  .atd-lines {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    fill: none;
    stroke: var(--atd-line);
  }

  .atd-lines path {
    vector-effect: non-scaling-stroke;
    stroke-width: 1.5;
    transition: stroke 200ms;
  }

  .atd-lines path[data-state] {
    stroke: var(--atd-ink);
    stroke-width: 2.5;
  }

  .atd-lines path[data-state='rejected'] {
    stroke: var(--atd-bad);
  }

  .atd-place,
  .atd-place:not([data-now]) {
    position: relative;
    display: grid;
    grid-area: var(--row) / var(--col);
    min-height: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .atd * {
    transition: none;
  }
}
```

**Step 3: Put it in the tab.** In `projects-section.tsx`, delete `AgentsSoon`, load the demo on demand like `WorkWebsites`, change the tab's `<b>Soon</b>` to `<b>1</b>`, preload it on hover and focus of the tab, import `type AgentRun` from `@/lib/agent-run`, and use:

```tsx
const loadAgents = async () => {
  const [{ AgentTeamDemo }, { default: run }] = await Promise.all([
    import('@/components/landing/agent-team/agent-team-demo'),
    import('@/content/agent-runs/solar-quote-team.json')
  ])

  return function SolarQuoteTeam() {
    return <AgentTeamDemo run={run as AgentRun} />
  }
}

const WorkAgents = dynamic(loadAgents, {
  ssr: false,
  loading: () => <div className='min-h-[60vh]' aria-hidden='true' />
})
```

and on the tab:

```tsx
      <Tabs.Tab
        value='agents'
        id='work-agents'
        className='wk-tab'
        onPointerEnter={() => void loadAgents()}
        onFocus={() => void loadAgents()}
      >
        Multi-AI Agentic and Workflow System <b>1</b>
      </Tabs.Tab>
```

**Step 4: A page to share.** `/agent-demo` follows `src/app/(landing)/demos/page.tsx`: same nav, footer and metadata helper, a one-line heading, then the demo. Add it to the sitemap under `/demos`. Skip the 3D scene, so the demo is the first thing seen.

**Step 5: Check it.** Run these side by side: `pnpm check-types`, `pnpm lint`, `pnpm test:demos`. Then in a browser at 1440 and 375 px: click through all steps, use the keyboard alone, no sideways scroll, and no console errors. On phones and tablets the map shows only the two sides of the current hand-off, on purpose.

**Step 6: Commit.**

---

### Task 8: Publish

1. Build in a detached worktree (`pnpm install --frozen-lockfile --prefer-offline && pnpm build`), never in the main folder.
2. Show Ramon screenshots at both sizes and wait for a yes.
3. Merge to `main`, push, and check `/agent-demo` and the homepage tab on the live site.
4. Ask Ramon, separately, about a public repo, a film and Upwork images.

---

## Not in this plan

A rebuild of Mission Control, live agent calls from the website, a second story, charts, and UI Stacks Pro parts.
