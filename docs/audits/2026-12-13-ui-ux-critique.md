# Mission Control and Client Desk: UI/UX critique

Date: 2026-12-13. Mission Control checked on branch `claude/audit-p1-fixes` (local, signed in, 1440×900); Client Desk on ramonvallejera.com/dashboard. Follows the functional audit in `2026-12-13-mission-control-client-desk-audit.md`.

Method: a design review plus measured checks run in each page (contrast, text size, tap size, control names, focus rings, page height). The `impeccable` scanner was not installed, so its pattern scan was not run.

## Measured

| View | Controls | Text under 11.5px | Low contrast | Text on see-through glass | Page height |
| --- | --- | --- | --- | --- | --- |
| MC Overview | 33 | 41 | 1 | 154 | 2,518px |
| MC Tasks | 30 | 3 | 3 ("Live: cards move…" 3.3:1) | 36 | 1,459px |
| MC Hermes | 25 | 0 | 0 | 11 | 900px |
| MC Agents | 106 | 118 | 1 ("Showing 14 of 14" 3.3:1) | 447 | **6,699px** |
| MC Schedule | 49 | 0 | 0 | 44 | 2,357px |
| Desk Overview | 40 | 5 | n/a | — | 1,402px |
| Desk Playbook | 46 | 6 | n/a | — | 1,141px (7 tick boxes under 24px) |
| Desk Tools | 33 | 17 | n/a | — | 1,443px |

- Icon-only navigation: Mission Control 7 of 8 items, Client Desk 10 of 11 (the label shows only on the active item).
- Client Desk hover: same problem Mission Control had. `--surface-2` vs `--surface` is 1.17:1; most hovers change only a border or text colour, and cards only lift 3px.
- Focus rings are present on every control checked (good).

## Health score (Nielsen, 0–4)

| # | Heuristic | Score | Key issue |
| --- | --- | --- | --- |
| 1 | Visibility of system status | 2 | Header now says "2 missions blocked", but nothing on the page leads to them; "Waiting on you" still says nothing. |
| 2 | Match with the real world | 2 | "AgentOS cockpit", "Collective radar", "Token capital", "Hermes Orchestrator": labels describe the system, not your work. |
| 3 | User control and freedom | 3 | Filters, Escape and cancel work; no undo on the Desk's Delete client. |
| 4 | Consistency and standards | 2 | Five ways to start a mission; two approval queues (Overview and Agents → "Waiting for your approval"); two visual systems (MC glass vs Desk editorial). |
| 5 | Error prevention | 2 | Desk "Delete" sits beside the client picker; tool switches look live when nothing can run (now labelled). |
| 6 | Recognition over recall | 1 | Icon-only nav in both apps; three MC sections hidden behind a sideways scroll. |
| 7 | Flexibility and efficiency | 3 | Command palette, slash commands and search are good shortcuts. |
| 8 | Aesthetic and minimalist design | 1 | Agents is 7.5 screens of 11 stacked sections; decorative pieces (radar, Bot City) lead; 650+ texts sit on glass over a photo. |
| 9 | Error recovery | 2 | A blocked step shows no reason or raw output to act on. |
| 10 | Help and documentation | 2 | Docs and Guides exist but are not linked from the place you get stuck. |
| | **Total** | **20/40** | Low end of the usual range for working dashboards. |

## Priority issues

1. **[P1] The home page does not route you to stuck work.** The pill counts blocked missions, the cockpit shows "Errors 3" in amber, and "Waiting on you" says nothing. Fix: make "Waiting on you" the single inbox for anything that needs you (submitted results, approvals, blocked steps with their reason and Retry / Cancel), and make the pill and the error count link to it.
2. **[P1] Agents is a 6,700px scroll.** The roster you manage is about 3 screens down, behind a 3D office toy. Fix: split into sub-tabs (Roster · Health · Budgets · Capabilities), put the roster first, move Bot City and Agent Map to an optional "Map" tab, and merge its approval queue into the one inbox.
3. **[P1] Navigation you have to memorise.** 17 of 19 nav items across both apps are bare icons, and Mission Control hides Content, Suite and Subscriptions in a sideways scroll. Fix: show labels at ≥1280px (icons plus text), group the rare views under "More", and add tooltips everywhere else.
4. **[P2] Glass over a photo costs legibility.** 650+ text nodes sit on see-through panels; small labels fail contrast where the photo is light, and the Desk photo carries a third-party watermark. Fix: panels at ≥92% opacity, wallpaper as an optional blurred band behind the header only, and drop the watermarked image.
5. **[P2] Tiny uppercase labels everywhere.** 41 labels on Overview and 118 on Agents are under 11.5px (eyebrows like "QUEUE", "AGENTOS COCKPIT"). Fix: one label style at 12px+, sentence case, and remove eyebrows that repeat the heading.

Also: give the Client Desk the same hover treatment just shipped for Mission Control; enlarge Playbook tick boxes to a 32px hit area; move Desk "Delete client" into a menu with a confirm step.

## Does it look AI-made?

Partly. Mission Control has the tells: glass cards over a photo, a hero metrics strip, rows of identical cards, mono uppercase eyebrows on every block, decorative radar and city. The Client Desk is more distinctive (serif headings, warm editorial layout, real content first) and is the better model for both.

## After fixes (same day, branch `claude/audit-p1-fixes`, not yet committed)

| Measure | Before | After |
| --- | --- | --- |
| Agents page height (1440×900) | 6,699px, 11 sections | Roster 2,917px; Health 1,381; Budgets 1,218; Capabilities 1,032; Map 2,607 |
| Low-contrast text (opaque backgrounds) | 1–3 per view | 0 on every view |
| Text under 11.5px | Overview 41, Agents 118 | 1 per view |
| Nav items with a visible label at 1440px | 1 of 8 | 6 of 6 (5 views + More) |
| Phone (375px) sideways scroll | Agents 829px, Health 981px, Hermes 526px, Content 412px | 375px everywhere |
| Desk hover vs surface | 1.17:1 | 1.39:1 at 22%; now 26%, matching Mission Control (1.49:1) |

What changed:
- **One inbox.** "Waiting on you" lists blocked steps with their last reason, Retry for worker steps and Open / cancel, plus task-agent requests with Approve / Decline. The header status pill opens it; the Agents page no longer has its own approve buttons.
- **Agents tabs.** Roster (default) · Health · Budgets · Capabilities · Map. Bot City and the agent map moved to Map.
- **Navigation.** Content, Product Suite and Subscriptions sit under More; labels show from 1440px; the status pill moved into the workspace strip beside the connection status. On phones the bottom bar has six items in six columns.
- **Labels.** Section labels are sentence case at 12.5px; four that repeated their heading were removed; metric names and chips are 12px; muted helper text uses the secondary ink.
- **Client Desk.** Terracotta hover on rows and buttons, accent outline on cards, 22px Playbook ticks, "Delete client" / "Yes, delete". The sealed script is unchanged.

Rescore: 1 Visibility 3 · 2 Match 2 · 3 Control 3 · 4 Consistency 3 · 5 Error prevention 3 · 6 Recognition 2 (labels only from 1440px) · 7 Efficiency 3 · 8 Minimalism 2 (glass kept by choice) · 9 Recovery 3 · 10 Help 2 = **26/40** (was 20).

Left for Ramon: the desk wallpaper with the watermark is his own upload (Settings → Wallpaper); jargon names such as "Hermes Orchestrator", "Collective radar" and "Token capital" were left as they are.
