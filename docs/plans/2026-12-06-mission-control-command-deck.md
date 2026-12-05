# Mission Control Command Deck Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task.

**Goal:** Turn the seven-view Mission Control page into the four-view Command deck: Today, Missions, Agents and Settings. The design is in [2026-12-06-mission-control-command-deck-design.md](2026-12-06-mission-control-command-deck-design.md).

**Architecture:**

- A pure routing module maps URL hashes and old view names onto the four views.
- `mission-control.tsx` keeps the header, the overview polling and the task modal, and renders one view component per view.
- `LiveMissions` stays the single owner of mission data. Only its `view` modes change.
- The view components reuse the existing panels. New layout CSS lives in one file.
- No API, database or worker changes.

**Tech stack:** Next.js App Router (client components), React 19 with the React Compiler, plain CSS with the `.mc-*` tokens, lucide-react, and `node --test` with TypeScript transpiled through `typescript`, the same way `tests/mission-control-library.test.mjs` does it.

**Where to work:**

- Worktree: `.claude/worktrees/command-deck`, branch `mission-control/command-deck`. Abbreviated MC = `src/app/(dashboard)/dashboards/mission-control`.
- Never `git add -A`. Stage explicit paths only.
- Don't run a dev server on port 3000; Ramon's runs there.

**Rules for every task:**

- React Compiler lint rejects new manual `useCallback` or `useMemo` and render-time counters. Write plain functions.
- Keep the existing `.mc-*` tokens; don't add hex colours.
- Comments inside JSX attributes break either prettier or eslint, so put them above the element.
- Run `pnpm check-types` and `pnpm lint` before every commit.

---

### Task 1: View routing module (TDD)

**Files:**

- Create: `src/lib/mission-control/views.ts`
- Test: `tests/mission-control-views.test.mjs`

**Step 1: Write the failing test.**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/mission-control/views.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const moduleExports = {}
new Function('exports', javascript)(moduleExports)
const { parseView, VIEWS } = moduleExports

test('lists the four views in nav order', () => {
  assert.deepEqual([...VIEWS], ['today', 'missions', 'agents', 'settings'])
})

test('reads new view names from the hash', () => {
  for (const view of VIEWS) assert.equal(parseView('#' + view), view)
  assert.equal(parseView('missions'), 'missions')
})

test('maps old view names', () => {
  const cases = { brief: 'today', activity: 'today', map: 'agents', board: 'agents',
    timeline: 'missions', approvals: 'missions' }
  for (const [old, next] of Object.entries(cases)) assert.equal(parseView('#' + old), next)
})

test('falls back to today', () => {
  for (const value of ['', '#', '#nope', '#__proto__', '#constructor', undefined, null])
    assert.equal(parseView(value), 'today')
})
```

**Step 2:** Run `node --test tests/mission-control-views.test.mjs`. Expected: FAIL, because `views.ts` doesn't exist yet.

**Step 3: Write the module.**

```ts
export const VIEWS = ['today', 'missions', 'agents', 'settings'] as const
export type View = (typeof VIEWS)[number]

const legacy: Record<string, View> = {
  brief: 'today',
  activity: 'today',
  map: 'agents',
  board: 'agents',
  timeline: 'missions',
  approvals: 'missions'
}

export function parseView(value: string | null | undefined): View {
  const name = (value ?? '').replace(/^#/, '')

  if ((VIEWS as readonly string[]).includes(name)) return name as View

  return Object.hasOwn(legacy, name) ? legacy[name] : 'today'
}
```

**Step 4:** Run the test again. Expected: PASS. Then add `tests/mission-control-views.test.mjs` to the `test:mission-control` script in `package.json`. It's already covered if the script globs `tests/mission-control*.test.mjs`, so check before editing.

**Step 5:** Commit `src/lib/mission-control/views.ts`, `tests/mission-control-views.test.mjs` and `package.json` (only if changed), with the message "Add Mission Control view routing".

---

### Task 2: Shell with four views and view stubs

**Files:**

- Modify: `MC/mission-control.tsx`
- Create, as stubs that render `null`, to be filled by Tasks 4 to 7: `MC/views/today-view.tsx`, `MC/views/missions-view.tsx`, `MC/views/agents-view.tsx`, `MC/views/settings-view.tsx`

**In `mission-control.tsx`:**

1. Delete `type View`. Import `parseView`, `VIEWS` and `type View` from `@/lib/mission-control/views`.
2. Replace `nav` with four entries: Today (`Sun`), Missions (`Compass`), Agents (`Bot`) and Settings (`SlidersHorizontal`). Replace `titles` and `viewDescriptions` with:
   - Today: "Good to see you, Ramon.", with the description "What needs you, what is moving, and what it costs."
   - Missions: "Missions", with "Objectives, tasks, approvals and their timeline."
   - Agents: "Agents", with "Who is working, the board, and how the company performs."
   - Settings: "Settings", with "Limits, rhythms and the knowledge library."
3. Set the initial state to `useState<View>('today')`. In `syncView`, use `setView(parseView(window.location.hash))`. In the `mc-navigate` listener, use `setView(parseView(String(detail)))`.
4. Make `openTask` set `url.hash = 'agents'`. In the effect that reopens a task from `?task=`, change `view !== 'board'` to `view !== 'agents'`.
5. Make `openSampleBoard` set `'agents'`. Make the brand button set `'today'`.
6. Delete the `departments` array, `selectedDepartment`, `departmentDialog`, the department `<dialog>`, the `MissionCard` component, and every `view === 'brief' | 'map' | 'timeline' | 'approvals' | 'activity'` block, along with the old `LiveMissions` and `CompanyPerformance` calls in the shell.
7. In place of those blocks, render:

```tsx
{view === 'today' && <TodayView overview={overview} connection={connection} />}
{view === 'missions' && <MissionsView />}
{view === 'agents' && (
  <AgentsView
    overview={overview}
    sampleTasks={tasks}
    liveTasks={liveTasks}
    startWithSample={startWithSampleBoard}
    onOpenTask={openTask}
  />
)}
{view === 'settings' && <SettingsView overview={overview} connection={connection} />}
```

8. Keep the task `<dialog>`. Remove imports that are now unused.
9. Add `className='mc-shell'` to the outer `.mc` div, so Task 8 can add the bottom tab bar.

**Stub props (export them so later tasks keep the same signatures):**

```ts
// views/today-view.tsx
export type TodayViewProps = { overview: MissionControlOverview | null; connection: string }
// views/agents-view.tsx
export type AgentsViewProps = {
  overview: MissionControlOverview | null
  sampleTasks: AgentBoardTask[]
  liveTasks: AgentBoardTask[]
  startWithSample: boolean
  onOpenTask: (task: AgentBoardTask) => void
}
// views/settings-view.tsx
export type SettingsViewProps = { overview: MissionControlOverview | null; connection: string }
```

**Check:** run `pnpm check-types`, `pnpm lint` and `node --test tests/mission-control-views.test.mjs`.

**Commit:** "Mission Control shell: four views with hash routing".

---

### Task 3: LiveMissions modes

**Files:**

- Modify: `MC/live-missions.tsx`

**Changes:**

1. Set `type LiveView = 'today' | 'missions' | 'agents' | 'timeline'`.
2. Rename `view === 'brief'` to `view === 'today'`, and redesign that block as **Needs you**:
   - Use a `<section className='mc-panel mc-needs'>` with the heading "Needs you" and a count badge equal to `attention.length + (pendingActions ?? 0)`.
   - If `pendingActions` is greater than 0, the first row is "N ClickUp decisions waiting" with a Review button. The button dispatches `mc-navigate` with `'missions'` and sets `location.hash` to `'missions'`; approvals render in Missions.
   - Each `attention` item becomes a row, `<div className='mc-needs-row' data-status={a.status}>`, containing:
     - a status dot `<span className='mc-dot' data-tone=...>`, amber for blocked or returned and terracotta for submitted;
     - the mission title in bold and the task title;
     - a button whose label is "Accept or return" for submitted and "Unblock" for blocked or returned. It calls `selectMission(a.mission.id)` and then navigates to `'missions'`.
   - Show at most 6 rows, then "and N more".
   - When there is nothing to show: "Nothing needs you right now." in `.mc-note`.
   - Then add a compact **Live missions** list for `open`. Each row, `<button className='mc-mission-row'>`, shows the title, the owner or department, a progress bar (accepted assignments over total, using `<span className='mc-progress'><i style={{ width: pct + '%' }} /></span>`) and the due date. Clicking a row selects the mission and navigates to Missions.
   - Remove the old four-number `mc-live-metrics` block.
3. Merge the `view === 'map'` and `view === 'board'` blocks into `view === 'agents'`. Keep both bodies in order, the department queues first.
4. Change `(view === 'timeline' || view === 'activity')` to `view === 'timeline'`, and title it "Mission timeline".
5. Leave `view === 'missions'` as it is. Add `className='mc-missions-split'` to its outer wrapper, so the list and the detail can sit side by side through CSS in Task 8.

**Check:** run `pnpm check-types` and `pnpm lint`.

**Commit:** "LiveMissions: Today, Missions, Agents and Timeline modes".

---

### Task 4: Today view

**Files:**

- Modify: `MC/views/today-view.tsx`

**Layout:**

```tsx
<div className='mc-deck'>
  <div className='mc-deck-main'>
    <LiveMissions view='today' />
    <CompanyPerformance brief />
  </div>
  <aside className='mc-deck-rail' aria-label='Right now'>
    {/* Agents now, Spend today, Connection: see below */}
  </aside>
</div>
```

**Rail panels:**

- **Agents now.** Read `runtime-limits.tsx` and `lib/mission-control/types.ts` to find where per-profile status lives. `GET /api/mission-control/runtime` returns `HermesWorkerDiagnostics` with `profiles[]`, each with `active` and `lastCheck`. Fetch it the same way `LiveMissions` does (Supabase session bearer, `cache: 'no-store'`, a 30-second interval). List each profile with a dot: green if `active.length > 0`, grey otherwise. If the fetch fails, show "Worker status unavailable".
- **Spend today.** Use the same runtime response if it carries today's token or cost usage and budget. If it doesn't, leave this panel out. Don't invent numbers.
- **Dispatch paused.** If the response shows dispatch is paused, show an amber notice with a button that navigates to `'settings'`.
- **Connection.** Show the `connection` prop with the existing `.mc-status` dot.

No sample data in this view.

**Check:** run `pnpm check-types` and `pnpm lint`.

**Commit:** "Mission Control Today view".

---

### Task 5: Missions view

**Files:**

- Modify: `MC/views/missions-view.tsx`

Render, in this order:

1. `<LiveMissions view='missions' />`
2. A `<section className='mc-deck-section'>` headed "Decisions", containing `<MissionApprovals />` and `<KickoffApproval />`.
3. `<LiveMissions view='timeline' />`

Two `LiveMissions` instances each load data on their own. That is acceptable: two GETs every 30 seconds. They stay consistent because both listen to `mc-missions-changed`.

Before relying on that, check that `LiveMissions` refreshes on `mc-missions-changed`. If it doesn't, add that event to the listener next to `mc-actions-changed` in `live-missions.tsx`. That is the only allowed edit to that file in this task.

**Check:** run `pnpm check-types` and `pnpm lint`.

**Commit:** "Mission Control Missions view".

---

### Task 6: Agents view

**Files:**

- Modify: `MC/views/agents-view.tsx`

Render, in this order:

1. `<LiveMissions view='agents' />`
2. `<AgentBoard tasks={sampleTasks} liveTasks={liveTasks} live={overview?.source === 'hermes' ? overview : null} initialSource={startWithSample ? 'sample' : undefined} onOpenTask={onOpenTask} />`
3. A **Hermes observations** panel showing `overview?.telemetry`: detail coverage received of requested, and task history status. Move it from the old Activity view's "Hermes task history" row.
4. `<CompanyPerformance />`

If `AgentBoard` already badges sample data, keep that. If it doesn't, add a "Sample" badge, `<span className='mc-sample-badge'>Sample</span>`, in its heading when it shows sample tasks.

**Check:** run `pnpm check-types` and `pnpm lint`.

**Commit:** "Mission Control Agents view".

---

### Task 7: Settings view

**Files:**

- Modify: `MC/views/settings-view.tsx`

Render `<RuntimeLimits />`, `<OperatingRhythms />` and `<KnowledgeLibrary />`. Below them, add a "Connections" panel carrying over the old Activity view's "Mission Control overview" health row, which uses `connection`.

**Check:** run `pnpm check-types` and `pnpm lint`.

**Commit:** "Mission Control Settings view".

---

### Task 8: Command deck CSS

**Files:**

- Create: `MC/command-deck.css`
- Modify: `MC/page.tsx` to import it after the other CSS files.
- Modify: `MC/appearance.tsx` so the default wallpaper is off, but only where it sets the default. Saved preferences stay as they are.

**Classes to define, using only the `--mc-*` tokens:**

- `.mc-deck`: a grid, `minmax(0, 1fr) 320px`, gap 20px. A single column below 1100px.
- `.mc-deck-main`: the main column.
- `.mc-deck-rail`: sticky, `top: 88px`.
- `.mc-needs`: `.mc-needs-row` is a grid (dot, text, button) with 12px padding, separated by `--mc-line` rules. The row button is the accent button style.
- `.mc-dot`: an 8px circle. `data-tone` set to ok, warn, accent or idle maps to `--mc-ok`, `--mc-warn`, `--mc-accent` and `--mc-muted`.
- `.mc-mission-row`: a grid of title, owner, progress and due date, using `--mc-mono` for numbers. `.mc-progress` is a 6px track of `--mc-raised`; its `i` child is filled with `--mc-accent`.
- `.mc-missions-split`: a two-column grid of `minmax(260px, 340px) 1fr` at 1100px and wider. The column selectors depend on the markup inside `LiveMissions` `view === 'missions'`, so read it first.
- `.mc-sample-badge`: a small mono uppercase pill on `--mc-warn-soft`.
- Below 760px: `.mc-nav` becomes a fixed bottom tab bar, full width, with a `--mc-surface` background, a top border of `--mc-line` and `padding-bottom: env(safe-area-inset-bottom)`. Each button is a column of icon over short label. Add `padding-bottom: 84px` to `.mc-content`.

Dark mode should work through the token overrides that already exist. Don't add extra colours.

**Check:** run `pnpm lint`. Don't run prettier on the CSS globally.

**Commit:** "Command deck layout and mobile tab bar".

---

### Task 9: Verification (lead, not a subagent)

1. Run `pnpm check-types`, `pnpm lint`, `pnpm test:mission-control` and `pnpm build`, all in the worktree.
2. Start the worktree's own dev server on a spare port, not 3000. Open `/dashboards/mission-control` signed in, then:
   - Check every view, desktop width and 375px wide, light mode, plus Today in dark mode.
   - Check that old links (`#brief`, `#board`, `#approvals`) land on the right new view.
   - Exercise one harmless action, such as opening a mission or a board task, and confirm there are no console errors.
3. Measure the layout (rail width, the bottom tab bar on mobile). Editing source is not evidence.
4. Push the branch, open a PR and run the PR checks. Don't merge without Ramon.
