# Mission Control redesign: Command deck

Approved by Ramon on 2026-12-06. Page: `/dashboards/mission-control`, a normal Next.js route in `src/app/(dashboard)/dashboards/mission-control/`, not the sealed `/dashboard` page.

## Problem

The page has seven views: Owner Brief, Company Map, Missions, Agent Board, Timeline, Approvals and Activity.

- `LiveMissions` appears in four of them.
- Hard-coded sample content sits next to live data, for example the "Client kickoff handoff" box and nine fixed department cards.
- The view is React state only, so a reload always returns to Owner Brief.
- No single place answers "what needs me right now?"

## Design

### Four views

| View | Replaces | Contents |
| --- | --- | --- |
| **Today** (default) | Owner Brief, Activity | See below. |
| **Missions** | Missions, Timeline, Approvals | A list (Active, Blocked and Done filters, and a New mission button) beside the selected mission's detail: tasks, plan review, approvals and timeline. |
| **Agents** | Company Map, Agent Board | The board columns, a roster of the five real `mc-*` Hermes profiles with their live status, and company performance. |
| **Settings** | The settings panels on Activity | Runtime limits, operating rhythms, the knowledge library and appearance. |

**Today** has three parts:

- **Needs you**: one queue with one main button per item. It holds pending ClickUp action approvals, kickoff approvals, plans waiting for review, submitted tasks to accept, and blocked tasks.
- **Live missions**: compact rows showing progress, owner and due date, followed by a recent-activity feed.
- **Right rail**: the agents working now, today's tokens and cost against the budget, and a warning when dispatch is paused.

### Routing

- The view lives in the URL hash: `#today`, `#missions`, `#missions/<id>`, `#agents` and `#settings`.
- Old names arriving through the `mc-navigate` event still work:
  - `brief` goes to Today.
  - `map` and `board` go to Agents.
  - `missions`, `timeline` and `approvals` go to Missions.
  - `activity` goes to Today.
- An unknown hash goes to Today.

### Visuals

- Keep the existing `.mc` tokens: terracotta `--mc-accent` on warm paper, Faustina headings, Inter body text, Geist Mono for numbers, and the dark mode overrides.
- Use one panel style throughout and a denser layout.
- Status dots: green means working, amber means blocked or waiting, grey means idle.
- The wallpaper option stays and is off by default.
- Below 760px, the four views move to a bottom tab bar.

### Sample content

Sample content appears only when the matching API returns nothing or is not set up yet, and it carries a visible "Sample" badge. It never appears beside live data.

### Code

There are no API, database or worker changes.

`mission-control.tsx` becomes a shell holding the header, nav, hash routing, the overview fetch and the status strip. The shell renders one of these new files:

- `views/today-view.tsx`
- `views/missions-view.tsx`
- `views/agents-view.tsx`
- `views/settings-view.tsx`

The existing components are reused: `PlanReview`, `MissionApprovals`, `KickoffApproval`, `AgentBoard`, `RuntimeLimits`, `OperatingRhythms`, `KnowledgeLibrary` and `CompanyPerformance`. `LiveMissions` keeps its single data owner. Its `view` modes change to `today`, `missions`, `agents` and `timeline`, because splitting its shared state would add risk for no visible gain. The "Needs you" queue is built in the browser from data the page already loads: assignments from `/missions`, plus the pending counts from `/actions` and `/kickoff`.

## Checks

- Run `pnpm check-types`, `pnpm lint`, `pnpm build` and `pnpm test:mission-control`.
- Add a small `node --test` test for the hash parser and the old-name mapping.
- Signed in, take screenshots of each view on desktop and mobile in light mode, plus Today in dark mode, before anything is committed.
- Every action that worked before must still work: create and update missions, approvals, kickoff decisions, runtime limits, rhythms and the library.

## Out of scope

- The Agent Board bridge to Hermes, which has its own session.
- Any change to the sealed `/dashboard` page or the dashboard chooser.
