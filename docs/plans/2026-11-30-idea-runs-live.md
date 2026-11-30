# Live Idea Runs in the Dashboard Implementation Plan

> **Superseded in part by** [idea runs v2](2026-11-30-idea-runs-v2-design.md): chat, Opus orchestration, the Automation pipeline and per-role models (`IDEA_MODEL` is now `IDEA_WORKER_MODEL`; the old name still works as a fallback).

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Implementers and reviewers run on Sonnet (Haiku for small tasks); Opus only orchestrates.

**Goal:** Ramon starts an idea run from the dashboard's Ideas tab, which has two sections: Automation and Business ideas. He watches it live, answers both gates there, and reads the output there. A worker on his Mac runs the `idea-gen` stages with `claude -p`.

**Architecture:**
- The dashboard queues a row in `public.idea_runs`.
- A Node worker started by launchd polls Supabase with the service key, claims the row, and runs each stage in `runs/<run>/` with `claude -p` and the existing Python helpers.
- After each stage it writes a partial `run.json` back. At each gate it stops and waits for Ramon's answer.
- The run folder is the source of truth (`next_stage.py` reads it), so retry and resume come for free.

**Tech Stack:** Python 3 + PyYAML (skill scripts, pytest via `uv`), Node 20+ ESM with no dependencies (worker, `node --test`), Supabase PostgREST, launchd, the sealed desk app (`dashboard-src/app.js` → `scripts/seal-dashboard.mjs seal`).

Design: `docs/plans/2026-11-30-idea-runs-live-design.md`.

**Ground rules for every task**
- `REPO=$(git rev-parse --show-toplevel)`. Always quote it when used: the path can contain spaces or an apostrophe.
- Never print, cat or grep-output the `rv-payload` base64 line in `public/dashboard/index.html`, or any value in `.env.local`. Use `grep -n` plus line ranges that exclude the payload lines.
- Never commit `dashboard-src/`, `runs/` or `.env*`.
- Run Python tests with `uv run --with pyyaml --with pytest pytest idea-gen/tests -q`.
- Run Node tests with `node --test scripts/`.
- Every commit message ends with a blank line and then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Database: run state and worker heartbeat

**Files:**
- Modify: `supabase/dashboard.sql` (append after the `idea_runs` block)

**Step 1: Append the SQL**

```sql
-- ---------- live idea runs (worker on Ramon's Mac) ----------
alter table public.idea_runs alter column data set default '{}'::jsonb;
alter table public.idea_runs add column if not exists input  jsonb;
alter table public.idea_runs add column if not exists status text;
alter table public.idea_runs add column if not exists stage  text;
alter table public.idea_runs add column if not exists gate   jsonb;
alter table public.idea_runs add column if not exists answer jsonb;
alter table public.idea_runs add column if not exists log    jsonb not null default '[]'::jsonb;
alter table public.idea_runs add column if not exists error  text;

alter table public.idea_runs drop constraint if exists idea_runs_status_check;
alter table public.idea_runs add constraint idea_runs_status_check check (
  status is null or status in ('queued','running','waiting_gate1','waiting_gate2','answered','done','failed','cancelled'));

create index if not exists idea_runs_status_idx on public.idea_runs (status) where status in ('queued','answered','running');

create table if not exists public.idea_worker (
  owner    uuid primary key references auth.users (id) on delete cascade,
  seen_at  timestamptz not null default now(),
  version  text
);
alter table public.idea_worker enable row level security;
drop policy if exists "Owner reads own worker" on public.idea_worker;
create policy "Owner reads own worker" on public.idea_worker
  for select to authenticated using (owner = (select auth.uid()));
```

The worker writes with the service key, which bypasses RLS, so the browser only needs `select` on `idea_worker`.

**Step 2: Commit**

```bash
git add supabase/dashboard.sql
git commit -m "feat(db): idea_runs run state and idea_worker heartbeat"
```

**Step 3 (Ramon, by hand):** paste the new block into the Supabase SQL Editor and run it. The controller asks Ramon. The worker can't run until this is done.

---

### Task 2: Intake modes (industry or own idea)

**Files:**
- Modify: `idea-gen/scripts/intake.py`
- Modify: `idea-gen/scripts/validate_stage.py` (intake checks)
- Modify: `idea-gen/stages/check.md`, `idea-gen/stages/ideate.md`, `idea-gen/stages/judge.md`
- Test: `idea-gen/tests/test_helpers.py`

**Step 1: Write the failing tests** (append to `idea-gen/tests/test_helpers.py`)

```python
from intake import write_intake
from common import load_stage
from validate_stage import validate

def test_intake_idea_mode_records_seed(tmp_path):
    out = write_intake(tmp_path, "AI receptionist for vets", "automation", "US", "", mode="idea")
    meta, body = load_stage(out)
    assert meta["mode"] == "idea" and meta["seed"] == "AI receptionist for vets"
    assert meta["industry"] == "AI receptionist for vets" and validate(meta) == []

def test_intake_default_mode_is_industry(tmp_path):
    meta, _ = load_stage(write_intake(tmp_path, "Dental clinics", "startup", "", ""))
    assert meta["mode"] == "industry" and "seed" not in meta

def test_intake_rejects_bad_mode(tmp_path):
    meta, _ = load_stage(write_intake(tmp_path, "x", "startup", "", ""))
    meta["mode"] = "other"
    assert any("mode" in e for e in validate(meta))
```

If `test_helpers.py` already imports these names differently, follow its existing import style.

**Step 2: Run them and confirm they fail**

`uv run --with pyyaml --with pytest pytest idea-gen/tests/test_helpers.py -q`. Expected: FAIL (unexpected keyword `mode`).

**Step 3: Implement**

`intake.py`:

```python
def write_intake(run, industry, idea_type, region, constraints, mode="industry"):
    mode = (mode or "industry").strip()
    meta = {"stage": "intake", "industry": industry.strip(), "idea_type": idea_type.strip(),
            "region": region.strip() or "none", "constraints": constraints.strip() or "none",
            "mode": mode}
    if mode == "idea":
        meta["seed"] = industry.strip()
    ...  # rest unchanged

if __name__ == "__main__":
    if len(sys.argv) not in (6, 7):
        print("usage: intake.py <run-folder> <industry-or-idea> <idea_type> <region> <constraints> [industry|idea]"); sys.exit(1)
    print(write_intake(*sys.argv[1:]))
```

`validate_stage.py`, in the intake branch next to the `idea_type` check:

```python
    if meta.get("mode", "industry") not in ("industry", "idea"):
        errs.append("intake: mode must be industry or idea")
    if meta.get("mode") == "idea" and not (isinstance(meta.get("seed"), str) and meta["seed"].strip()):
        errs.append("intake: mode idea needs a non-empty seed")
```

A missing `mode` means industry, so old runs stay valid.

Prompt changes (short, exact):
- `check.md`, after "Read `00-intake.md`…", add: `If intake has mode: idea, the industry field is Ramon's own idea (also in seed). Research the market it sells into. players: direct competitors to the seed idea and their prices. complaints: pains the seed claims to solve, and evidence for or against them.`
- `ideate.md`, after the "Shape by idea_type" list, add: `If intake has mode: idea: I1 is Ramon's seed idea, written up properly, with seed: true. Every other idea is a variant of it (a different buyer, a narrower wedge, a different channel or pricing), still solving selected P#. Generate 10–15 ideas in total instead of 15–25.`
- `judge.md`, under Rules, add: `Score the seed idea (seed: true) exactly like the others; don't favour it.`

**Step 4:** run all Python tests. Expected: PASS (85 existing + 3 new).

**Step 5: Commit**

```bash
git add idea-gen/scripts/intake.py idea-gen/scripts/validate_stage.py idea-gen/stages idea-gen/tests/test_helpers.py
git commit -m "feat(idea-gen): own-idea mode in intake, check, ideate and judge"
```

---

### Task 3: `next_stage.py` and partial `run.json`

**Files:**
- Create: `idea-gen/scripts/next_stage.py`
- Modify: `idea-gen/scripts/build_run_json.py`
- Test: `idea-gen/tests/test_next_stage.py`, `idea-gen/tests/test_build_run_json.py`

**Step 1: Write the failing tests**

`idea-gen/tests/test_next_stage.py`:

```python
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from next_stage import next_stage

def _w(run, name, front):
    (run / name).write_text("---\n" + front + "---\n# x\n")

def test_order(tmp_path):
    r = tmp_path
    assert next_stage(r) == "intake"
    _w(r, "00-intake.md", "stage: intake\n"); assert next_stage(r) == "check"
    _w(r, "01-check.md", "stage: check\n"); assert next_stage(r) == "diagnose"
    _w(r, "02-diagnose.md", "stage: diagnose\nitems: []\n"); assert next_stage(r) == "gate1"
    _w(r, "02-diagnose.md", "stage: diagnose\nitems: []\nselected: [P1]\n"); assert next_stage(r) == "ideate"
    _w(r, "03-ideas.md", "stage: ideas\n"); assert next_stage(r) == "judge"
    _w(r, "04-judge.md", "stage: judge\n"); assert next_stage(r) == "gate2"
    _w(r, "04-judge.md", "stage: judge\nselected: [I1]\n"); assert next_stage(r) == "refine"
    _w(r, "05-briefs.md", "stage: briefs\n"); assert next_stage(r) == "report"
```

Append to `idea-gen/tests/test_build_run_json.py`, reusing that file's existing run fixture:

```python
def test_partial_builds_from_early_stages(run_fixture_path):
    # delete 03, 04 and 05 from the fixture run first
    ...
    data = build(run_fixture_path, partial=True)
    assert data["partial"] is True and data["ideas"] == [] and data["briefs"] == []
    assert data["findings"] and data["pains"]
    assert data["intake"]["mode"] == "industry"

def test_partial_with_only_intake(tmp_path):
    ...  # write 00-intake.md only
    data = build(tmp_path, partial=True)
    assert data["findings"] == [] and data["ranking"] == []

def test_full_build_still_requires_all_stages(...):
    ...  # missing 05 without partial → main returns 1 (existing behaviour)
```

Adapt the fixture names to what `test_build_run_json.py` already defines. Read it first.

**Step 2:** run them. Expected: FAIL.

**Step 3: Implement**

`next_stage.py`:

```python
"""Print the next stage for a run folder. Usage: next_stage.py <run>
intake · check · diagnose · gate1 · ideate · judge · gate2 · refine · report"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

def _selected(path):
    try:
        return bool(load_stage(path)[0].get("selected"))
    except Exception:
        return False

def next_stage(run):
    run = Path(run)
    has = lambda n: (run / n).exists()
    if not has("00-intake.md"): return "intake"
    if not has("01-check.md"): return "check"
    if not has("02-diagnose.md"): return "diagnose"
    if not _selected(run / "02-diagnose.md"): return "gate1"
    if not has("03-ideas.md"): return "ideate"
    if not has("04-judge.md"): return "judge"
    if not _selected(run / "04-judge.md"): return "gate2"
    if not has("05-briefs.md"): return "refine"
    return "report"

if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: next_stage.py <run>"); sys.exit(1)
    print(next_stage(sys.argv[1]))
```

`build_run_json.py`: `build(run, partial=False)`.
- With `partial=True`, a missing stage file gives `{}` instead of raising. Use a helper `_meta(path)` that returns `load_stage(path)[0]` if the file exists, else `{}`, but only when partial. Missing lists become `[]`.
- Add `"partial": partial` to the output.
- Extend the intake keys with `"mode"` (default `"industry"`) and `"seed"`.
- `main` accepts `build_run_json.py <run> [--partial]`.
- Keep the existing never-raise contract and the list-type check (it still applies to lists that are present).

**Step 4:** run all Python tests. Expected: PASS.

**Step 5: Commit**

```bash
git add idea-gen/scripts/next_stage.py idea-gen/scripts/build_run_json.py idea-gen/tests
git commit -m "feat(idea-gen): next_stage.py and partial run.json for live runs"
```

---

### Task 4: Worker core (pure, injected I/O)

**Files:**
- Create: `scripts/idea-worker/lib.mjs`
- Create: `scripts/idea-worker/fixtures/` (stage outputs a fake `claude` writes)
- Test: `scripts/idea-worker/lib.test.mjs`

**Design:** everything that talks to the outside world is passed in as an argument, so the tests can fake it.
- `exec(cmd, args, {cwd, signal, timeoutMs}) → Promise<{code, stdout, stderr}>`
- `db` with `get(id)`, `update(id, fields)`, `claim(id, fromStatus)` returning the row or null, `nextJob()` returning the row or null, `heartbeat()` and `requeueRunning()`
- `log(msg)`

The real Python helpers run in the tests, through a real `exec` that only fakes `claude`.

**Step 1: Fixtures**
- Copy `runs/2026-11-30-dental-clinics/{01-check.md,02-diagnose.md,03-ideas.md,04-judge.md,05-briefs.md}` into `scripts/idea-worker/fixtures/`.
- Strip the `selected:` key from `02-diagnose.md` and `04-judge.md`, and strip `total` and the ranking table that `score.py` added in `04-judge.md`, so the files look like raw agent output. Use a small Python one-off with yaml, then run `validate_stage.py` on each.
- Also write `fixtures/check-market.yaml`, `check-players.yaml` and `check-complaints.yaml` by splitting `01-check.md`'s items by `angle`. Merge renumbers them anyway.
- Shorten each list to about 5 items so the files stay small.
- These fixtures contain public research findings only, so they're fine to commit.

**Step 2: Write the failing tests** (`scripts/idea-worker/lib.test.mjs`, using `node:test`)

```js
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { advance, realExec, gateFor } from "./lib.mjs";

const FIX = new URL("./fixtures/", import.meta.url).pathname;

// fake claude: reads the stage from the prompt and copies the fixture file into the run dir
function fakeExec(calls, { failValidateOnce = false } = {}) {
  let failed = false;
  return async (cmd, args, opts) => {
    if (cmd !== "claude") return realExec(cmd, args, opts);
    const prompt = args[args.indexOf("-p") + 1];
    calls.push(prompt);
    const m = prompt.match(/stages\/(\w+)\.md/); const stage = m[1];
    const angle = (prompt.match(/ANGLE: (\w+)/) || [])[1];
    const map = { diagnose: "02-diagnose.md", ideate: "03-ideas.md", judge: "04-judge.md", refine: "05-briefs.md" };
    if (stage === "check") cpSync(join(FIX, `check-${angle}.yaml`), join(opts.cwd, `check-${angle}.yaml`));
    else if (failValidateOnce && stage === "ideate" && !failed) { failed = true; (await import("node:fs")).writeFileSync(join(opts.cwd, "03-ideas.md"), "---\nstage: ideas\nitems: []\n---\n"); }
    else cpSync(join(FIX, map[stage]), join(opts.cwd, map[stage]));
    return { code: 0, stdout: "written", stderr: "" };
  };
}

function fakeDb(row) {
  const rows = new Map([[row.id, { log: [], ...row }]]);
  return {
    rows,
    get: async (id) => rows.get(id),
    update: async (id, f) => { rows.set(id, { ...rows.get(id), ...f }); return rows.get(id); },
  };
}

function setup(extra = {}) {
  const runsDir = mkdtempSync(join(tmpdir(), "runs-"));
  const row = { id: "r1", run: "2026-11-30-test", status: "running",
    input: { text: "Dental clinics", mode: "industry", idea_type: "automation", region: "US", constraints: "" }, ...extra };
  return { runsDir, row, db: fakeDb(row) };
}

test("runs to gate 1 and stops waiting", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  await advance(row, { db, exec: fakeExec(calls), runsDir, log() {} });
  const r = db.rows.get("r1");
  assert.equal(r.status, "waiting_gate1");
  assert.deepEqual(r.gate, { kind: "pains" });
  assert.equal(calls.filter(p => p.includes("stages/check.md")).length, 3);
  assert.ok(r.data.findings.length > 0 && r.data.partial === true);
});

test("gate answers carry the run to done", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const deps = { db, exec: fakeExec(calls), runsDir, log() {} };
  await advance(row, deps);
  const pains = db.rows.get("r1").data.pains.map(p => p.id).slice(0, 2);
  await db.update("r1", { status: "answered", answer: { ids: pains } });
  await advance(db.rows.get("r1"), deps);
  assert.equal(db.rows.get("r1").status, "waiting_gate2");
  const ideas = db.rows.get("r1").data.ranking.map(i => i.id).slice(0, 2);
  await db.update("r1", { status: "answered", answer: { ids: ideas } });
  await advance(db.rows.get("r1"), deps);
  const r = db.rows.get("r1");
  assert.equal(r.status, "done"); assert.equal(r.data.partial, false);
  assert.deepEqual(r.data.selected_ideas, ideas);
});

test("a stage that fails validation is retried once with the errors", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const deps = { db, exec: fakeExec(calls, { failValidateOnce: true }), runsDir, log() {} };
  await advance(row, deps);
  await db.update("r1", { status: "answered", answer: { ids: db.rows.get("r1").data.pains.map(p => p.id).slice(0, 2) } });
  await advance(db.rows.get("r1"), deps);
  assert.equal(calls.filter(p => p.includes("stages/ideate.md")).length, 2);
  assert.match(calls.find(p => p.includes("validator reported")), /ideate/);
});

test("cancelled between stages stops without further claude calls", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const exec = fakeExec(calls);
  const wrapped = async (c, a, o) => { const r = await exec(c, a, o); if (c === "claude") await db.update("r1", { status: "cancelled" }); return r; };
  await advance(row, { db, exec: wrapped, runsDir, log() {} });
  assert.equal(db.rows.get("r1").status, "cancelled");
  assert.ok(calls.length <= 3);
});

test("claude failing twice marks the run failed with a message", async () => {
  const { runsDir, row, db } = setup();
  const exec = async (c, a, o) => c === "claude" ? { code: 1, stdout: "", stderr: "boom" } : realExec(c, a, o);
  await advance(row, { db, exec, runsDir, log() {} });
  const r = db.rows.get("r1");
  assert.equal(r.status, "failed"); assert.match(r.error, /check/);
});

test("own-idea mode passes mode to intake", async () => {
  const { runsDir, row, db } = setup({ input: { text: "AI receptionist for vets", mode: "idea", idea_type: "automation", region: "US", constraints: "" } });
  await advance(row, { db, exec: fakeExec([]), runsDir, log() {} });
  assert.equal(db.rows.get("r1").data.intake.mode, "idea");
});
```

**Step 3:** run `node --test scripts/idea-worker/`. Expected: FAIL (module missing).

**Step 4: Implement `scripts/idea-worker/lib.mjs`**

```js
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SKILL_DIR = join(REPO, "idea-gen");
const PY = (script, ...args) => ["uv", ["run", "--with", "pyyaml", "python", join(SKILL_DIR, "scripts", script), ...args]];
const STAGE_FILE = { diagnose: "02-diagnose.md", ideate: "03-ideas.md", judge: "04-judge.md", refine: "05-briefs.md" };
const ANGLES = ["market", "players", "complaints"];
const STAGE_TIMEOUT = 15 * 60 * 1000;

export function realExec(cmd, args, { cwd, signal, timeoutMs = STAGE_TIMEOUT } = {}) {
  return new Promise((res) => {
    const p = spawn(cmd, args, { cwd, signal, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = ""; const t = setTimeout(() => p.kill("SIGTERM"), timeoutMs);
    p.stdout.on("data", d => out += d); p.stderr.on("data", d => err += d);
    p.on("error", e => { clearTimeout(t); res({ code: 1, stdout: out, stderr: String(e) }); });
    p.on("close", code => { clearTimeout(t); res({ code: code ?? 1, stdout: out, stderr: err }); });
  });
}

export function claudeArgs(prompt, model) {
  return ["-p", prompt, "--model", model, "--permission-mode", "acceptEdits",
    "--add-dir", SKILL_DIR,
    "--allowedTools", "WebSearch", "WebFetch", "Read", "Write", "Edit", "Glob", "Grep", "Bash(uv run:*)"];
}

function stagePrompt(dir, stage, { angle, errors } = {}) {
  let p = `Run folder: ${dir}\nRead "${SKILL_DIR}/stages/${stage}.md" and follow it exactly. Write your output file in the run folder.`;
  if (angle) p += `\nANGLE: ${angle}`;
  if (errors) p += `\nYour previous ${stage} output failed validation. The validator reported:\n${errors}\nFix the file in place.`;
  return p;
}

const now = () => new Date().toISOString();
const errText = (r) => (r.stdout + "\n" + r.stderr).split("\n").filter(l => l.startsWith("ERROR")).join("\n") || (r.stderr || r.stdout).slice(-500);

class Stop extends Error {}

export async function advance(row, { db, exec = realExec, runsDir = join(REPO, "runs"), model = process.env.IDEA_MODEL || "sonnet", log = console.log }) {
  const dir = join(runsDir, row.run); mkdirSync(dir, { recursive: true });
  let logLines = Array.isArray(row.log) ? row.log : [];
  const note = async (stage, msg, extra = {}) => { logLines = [...logLines, { at: now(), stage, msg }]; log(`[${row.run}] ${stage}: ${msg}`); await db.update(row.id, { stage, log: logLines, ...extra }); };
  const cancelled = async () => (await db.get(row.id))?.status === "cancelled";
  const run = async (cmd, args) => { if (await cancelled()) throw new Stop(); return exec(cmd, args, { cwd: dir }); };
  const py = async (script, ...a) => { const [c, args] = PY(script, ...a); const r = await run(c, args); if (r.code !== 0) throw new Error(`${script}: ${errText(r)}`); return r.stdout.trim(); };
  const partial = async () => { await py("build_run_json.py", dir, "--partial"); return JSON.parse(readFileSync(join(dir, "run.json"), "utf8")); };
  const claude = async (stage, opts) => { const r = await run("claude", claudeArgs(stagePrompt(dir, stage, opts), model)); if (r.code !== 0) throw new Error(`${stage}: claude exited ${r.code}: ${(r.stderr || r.stdout).slice(-300)}`); };
  const validated = async (stage) => {
    const file = join(dir, STAGE_FILE[stage]);
    await claude(stage);
    let [c, a] = PY("validate_stage.py", file); let v = await run(c, a);
    if (v.code !== 0 || !existsSync(file)) {
      await note(stage, "validation failed, retrying once");
      await claude(stage, { errors: errText(v) || "output file missing" });
      v = await run(c, a);
      if (v.code !== 0) throw new Error(`${stage}: ${errText(v)}`);
    }
  };

  try {
    if (row.status === "answered") {
      const ns = await py("next_stage.py", dir);
      const file = ns === "gate1" ? "02-diagnose.md" : ns === "gate2" ? "04-judge.md" : null;
      if (!file) throw new Error(`answered but next stage is ${ns}`);
      const ids = (row.answer?.ids || []).filter(x => typeof x === "string");
      await py("select_ids.py", join(dir, file), ids.join(","));
      await note(ns, `selected ${ids.join(", ")}`, { status: "running", gate: null, answer: null });
    }
    for (;;) {
      if (await cancelled()) throw new Stop();
      const ns = await py("next_stage.py", dir);
      if (ns === "intake") {
        const i = row.input || {};
        await py("intake.py", dir, String(i.text || ""), String(i.idea_type || "automation"), String(i.region || ""), String(i.constraints || ""), i.mode === "idea" ? "idea" : "industry");
      } else if (ns === "check") {
        await note("check", "researching market, players and complaints");
        await Promise.all(ANGLES.map(angle => claude("check", { angle })));
        await py("merge_check.py", dir);
      } else if (ns === "gate1" || ns === "gate2") {
        await db.update(row.id, { status: ns === "gate1" ? "waiting_gate1" : "waiting_gate2", gate: gateFor(ns), stage: ns, data: await partial() });
        await note(ns, "waiting for your picks");
        return;
      } else if (ns === "report") {
        await py("build_run_json.py", dir);
        const data = JSON.parse(readFileSync(join(dir, "run.json"), "utf8"));
        await db.update(row.id, { data: { ...data, partial: false } });
        await note("report", "done", { status: "done" });
        return;
      } else {
        await note(ns, "running");
        await validated(ns);
        if (ns === "judge") await py("score.py", dir);
      }
      await db.update(row.id, { data: await partial() });
      await note(ns, "finished");
    }
  } catch (e) {
    if (e instanceof Stop) { await note(row.stage || "run", "cancelled", { status: "cancelled" }); return; }
    await note(row.stage || "run", `failed: ${e.message}`, { status: "failed", error: String(e.message).slice(0, 1000) });
  }
}

export const gateFor = (ns) => ({ kind: ns === "gate1" ? "pains" : "ideas" });
```

Note: `build_run_json.py` writes `run.json` without `partial` in the full build. The worker sets `partial: false` itself, which keeps `checkRun` in the app happy.

**Step 5:** run `node --test scripts/idea-worker/`. Expected: PASS. If `uv` is slow, raise the test timeout with `--test-timeout=300000`.

**Step 6: Commit**

```bash
git add scripts/idea-worker
git commit -m "feat(worker): idea run state machine with tests"
```

---

### Task 5: Worker loop, Supabase client, launchd

**Files:**
- Create: `scripts/idea-worker/supabase.mjs`, `scripts/idea-worker/main.mjs`, `scripts/idea-worker/launchd.mjs`
- Test: `scripts/idea-worker/supabase.test.mjs`
- Modify: `package.json` (scripts)

**Step 1: Write the failing test.** `supabase.test.mjs` uses a fake `fetch` that records each call. It asserts:
- `claim(id,"queued")` sends a `PATCH /rest/v1/idea_runs?id=eq.<id>&status=eq.queued` with `Prefer: return=representation` and body `{"status":"running"}`. It returns the first row, or null on `[]`.
- `nextJob()` sends a `GET ...?status=in.(queued,answered)&order=created_at.asc&limit=1&select=*`.
- `heartbeat()` sends a `POST /rest/v1/idea_worker?on_conflict=owner` with `Prefer: resolution=merge-duplicates` and `{owner, seen_at, version}`.
- `requeueRunning()` sends a `PATCH ...?status=eq.running` with `{status:"queued"}`.
- Every request has the `apikey` and `Authorization: Bearer` headers.
- A non-2xx response throws an `Error` that includes the status, and never the key.

**Step 2:** run it and confirm it fails.

**Step 3: Implement `supabase.mjs`**: `makeDb({url, key, owner, fetch = globalThis.fetch})` returns `{get, update, claim, nextJob, heartbeat, requeueRunning}`. `update` sends `PATCH ?id=eq.<id>` with `return=representation`.

**Step 4: Implement `main.mjs`**
- Load `.env.local` with the same parser as `scripts/seal-dashboard.mjs` (export and reuse `parseEnvKey`-style parsing; read only the keys you need).
- Required keys: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `IDEA_OWNER_ID`. Optional: `IDEA_MODEL`.
- If any required key is missing, print which one by name only and exit 1. Never print values.
- On start, call `requeueRunning()` once. Only one worker exists, so a `running` row at start was interrupted.
- Every 5 s: `heartbeat()`, then `nextJob()`. If there's a job, `claim(row.id, row.status)` and then `advance(claimedRow, ...)`. Note that `advance` needs the pre-claim status for answered rows: pass `{...claimed, status: row.status}`.
- Catch every error and log it; never crash the loop.
- On SIGTERM, finish the current step and exit.
- Log to stdout. launchd sends it to the log file.

**Step 5: Implement `launchd.mjs install|uninstall`**
- Writes `~/Library/LaunchAgents/com.ramonvallejera.idea-worker.plist` with:
  - `ProgramArguments`: `[<node path from process.execPath>, <REPO>/scripts/idea-worker/main.mjs]`
  - `WorkingDirectory`: `REPO`
  - `RunAtLoad: true`, `KeepAlive: true`
  - `StandardOutPath` and `StandardErrorPath`: `~/Library/Logs/idea-worker.log`
  - `EnvironmentVariables.PATH`: the current `PATH`, so `uv` and `claude` resolve
- Then runs `launchctl bootout gui/<uid>/com.ramonvallejera.idea-worker` (ignoring failure) and `launchctl bootstrap gui/<uid> <plist>`.
- `uninstall` runs bootout and deletes the plist.
- XML-escape every path written into the plist (REPO contains an apostrophe).

**Step 6:** add to `package.json` scripts:

```json
"ideas:worker": "node scripts/idea-worker/main.mjs",
"ideas:worker:install": "node scripts/idea-worker/launchd.mjs install",
"ideas:worker:uninstall": "node scripts/idea-worker/launchd.mjs uninstall",
"test:worker": "node --test scripts/idea-worker/ scripts/seal-dashboard.test.mjs"
```

**Step 7:** run `node --test scripts/`. Expected: all PASS. Then run `node --check` on each new file.

**Step 8: Commit**

```bash
git add scripts/idea-worker package.json
git commit -m "feat(worker): Supabase loop, heartbeat and launchd install"
```

---

### Task 6: Dashboard adapter: live run API

**Files:**
- Modify: `public/dashboard/index.html`, the plain adapter `<script>` only, around the `/* ---------- ideas: public.idea_runs` block (line ~1220). Never touch the `rv-payload` lines.

**Changes:**
1. `loadIdeas` selects `id,run,data,input,status,stage,gate,answer,log,error,created_at,updated_at`. `ideaDoc` and `data()` pass these fields through.
2. Polling: after each `loadIdeas`, if any row's status is `queued`, `running`, `answered`, `waiting_gate1` or `waiting_gate2`, and `document.visibilityState === "visible"`, schedule `loadIdeas()` again in 3 s. Keep a single timer, cleared before rescheduling. On `visibilitychange` to visible, load immediately.
3. New methods on the `ideas` collection object (all return promises, and on failure reload and rethrow like the existing ones):
   - `start({run, input})`: `POST /rest/v1/idea_runs` with `{run, input, status:"queued", data:{}, log:[]}`, then `loadIdeas()`.
   - `answer(id, ids)`: `PATCH ?id=eq.<id>&status=in.(waiting_gate1,waiting_gate2)` with `{status:"answered", answer:{ids}}`.
   - `cancel(id)`: `PATCH ?id=eq.<id>&status=in.(queued,running,waiting_gate1,waiting_gate2,answered)` with `{status:"cancelled"}`.
   - `retry(id)`: `PATCH ?id=eq.<id>&status=in.(failed,cancelled)` with `{status:"queued", error:null}`.
   - `worker()`: `GET /rest/v1/idea_worker?select=seen_at,version&limit=1`, returning `{seenAt}` or null.
4. Keep `doc(id).set` and `delete` as they are (Import still works).

**Verify:** `node -e` is not possible on the HTML, so extract the adapter script by line range to a temp file and run `node --check` on it. Run `git diff -U0 public/dashboard/index.html | grep -c rv-payload` and expect 0.

**Commit:** `feat(dashboard): adapter API for live idea runs`

---

### Task 7: Ideas tab UI (sealed app)

**Files:**
- Modify: `dashboard-src/app.js` (git-ignored). Unseal first: `node scripts/seal-dashboard.mjs unseal` (needs `DASHBOARD_CONTENT_KEY` in `.env.local`, which is present). Back up the file to the scratchpad before editing.
- Modify: the `public/dashboard/index.html` body markup and the scoped `/* ideas */` CSS, if needed.

**Build, reusing the existing ideas code (`renderIdeas`, `checkRun`, `ideaToOpp`, `briefsInRank`, `hasOpp`, `esc`, `toast`, the `.confirm` pattern):**

1. **Sections:** a `.seg` segmented control in the Ideas `.ghead`: `Automation` and `Business ideas`.
   - The choice is stored in `lsSet("rv-ideas-section")`.
   - A run belongs to Business ideas when `(input?.idea_type || data.intake?.idea_type) === "startup"`, and to Automation otherwise. Imported content-type runs show under Business ideas.
   - The `#icount` count stays the total.
2. **New run form** (`.panel` with `.fld` fields), at the top of each section:
   - A mode `.seg` with `Industry` and `My idea`.
   - The text field. Its placeholder is "Dental clinics" for Industry mode and "AI receptionist for vet clinics" for My idea mode.
   - Region (default "US") and constraints.
   - A **Run** button that calls `ideas.start({run, input:{text, mode, idea_type: section==="automation"?"automation":"startup", region, constraints}})`.
   - The run name is `YYYY-MM-DD-<slug of text, max 40 chars>-<4 random base36 chars>`.
   - Validate the text inline: empty text shows "Enter an industry or your idea" and doesn't start a run.
   - Keep the Import button.
3. **Runs list:** a `.gcard` per run, as now, plus a mini stage bar (7 segments) and a status pill.
4. **Run view header:** the input text, the type, the mode, a status pill, and Cancel / Retry / Remove (Remove uses the existing confirm bar).
5. **Stage bar:** 7 steps: Research, Diagnose, Gate 1, Ideate, Judge, Gate 2, Briefs.
   - Map the row's `stage` and `status` to done, current or waiting.
   - Current pulses with a CSS animation (respect `prefers-reduced-motion`).
   - Waiting is amber, using the existing warning variable if there is one; otherwise add one scoped variable in the `#v-ideas` CSS.
6. **Worker banner:** if `ideas.worker()` returns `seenAt` older than 90 s, or null, while a run is queued or active, show "Worker offline · last seen <relative time>. Start it on your Mac: `pnpm ideas:worker:install`".
7. **Research feed:** while running, show `data.findings` (newest last), each with an angle pill and the source hostname. Link only http(s) sources, as now.
8. **Gate 1 card** (`status==="waiting_gate1"`):
   - A checklist of `data.pains` sorted by severity, descending, each with severity dots.
   - Buttons Top 3, Top 5 and Clear, plus a "n of N" counter.
   - **Continue** calls `ideas.answer(id, ids)`. Disable it while saving. An empty selection shows "Pick at least one".
9. **Gate 2 card** (`waiting_gate2`):
   - Join `data.ranking` with `data.ideas` for titles.
   - Each idea gets a score bar (total/5) and its five scores, and the judge reasons are expandable with `<details>`.
   - Tag the seed idea "your idea".
   - Top 3 and Top 5 buttons, and Continue.
10. **Output (`done`):** the existing run view (ranking, briefs, pains, sources), plus:
    - score bars in the ranking
    - the "your idea" tag
    - "Add to engagement" only in the Automation section
11. **Failed:** show the error text (escaped) and Retry.
12. **Notifications:** a small "Notify me" toggle that calls `Notification.requestPermission()`. When a run newly becomes `waiting_*` or `done` while the tab is hidden, fire `new Notification(...)`.
13. **Empty state:** give `#v-ideas .empty` the same glass treatment as `.panel` under `html.walled`, so it's readable on wallpaper.

**Rules:**
- `esc()` every run-derived string.
- No inline handlers. Use delegated listeners on `#v-ideas`, with the existing `bindIdeas`.
- No new colours outside the scoped `#v-ideas` CSS.
- Polling comes from the adapter's `onSnapshot`. The app only re-renders on snapshots.

**Verify:**
- `node --check dashboard-src/app.js`.
- Extend `t6b.js` (the scratchpad tests from Task 6 of the earlier plan) with:
  - `sectionOf(run)`
  - `stageState(row)`, covering each status
  - `runName(text)`, using the slug rules
- Then run `node scripts/seal-dashboard.mjs seal`.
- Round-trip: unseal to a copy and `cmp` it.
- `git diff --stat` should show only `public/dashboard/index.html`.

**Commit:** `feat(dashboard): live idea runs with gates, Automation and Business ideas sections`

---

### Task 8: Live end-to-end (with Ramon)

1. Ramon adds `SUPABASE_SERVICE_ROLE_KEY` and `IDEA_OWNER_ID` to `.env.local` himself:
   - the service key comes from Supabase → Project Settings → API
   - the owner id comes from Supabase → Authentication → Users → his user's UID
   
   Optionally he also adds `IDEA_MODEL=sonnet`.
2. `pnpm ideas:worker` in the foreground first. Expect "worker started" and heartbeats. Stop it with Ctrl-C, then run `pnpm ideas:worker:install`, and `tail ~/Library/Logs/idea-worker.log` shows heartbeats.
3. Preview `/dashboard#ideas`. Ramon signs in himself.
4. **Automation, Industry mode** "Plumbing contractors": the stage bar moves, the research feed fills, and the Gate 1 card appears. Ramon picks; Gate 2 follows, and the output appears. Add one idea to a test engagement and confirm the matrix row.
5. **Business ideas, My idea mode** "AI receptionist for vet clinics": seed I1 is tagged "your idea" and ranked honestly.
6. Cancel a third run mid-research, then Retry it, and confirm it resumes from the run folder.
7. Check the Wallpaper and Glass settings on the new cards, and that Projects and Calendar still work.
8. Run the full test suites, then finish the branch (merge or PR) with superpowers:finishing-a-development-branch.
