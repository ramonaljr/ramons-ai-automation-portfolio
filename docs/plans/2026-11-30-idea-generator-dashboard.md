# Idea Generator Dashboard Tab Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move the `/idea-gen` skill into this repo and add an **Ideas** tab to the private `/dashboard` that imports `run.json` files, shows runs, and sends an idea into a client engagement's Opportunity Matrix.

**Architecture:** The skill stays a Claude Code skill (Python scripts + prompts) under `idea-gen/`; a new `build_run_json.py` emits one versioned JSON file per run. The dashboard's app script lives sealed (AES-256-GCM) inside `public/dashboard/index.html`; a new `scripts/seal-dashboard.mjs` unseals it into git-ignored `dashboard-src/app.js` and seals it back. The site adapter gains an `ideas` collection backed by a new owner-only Supabase table `idea_runs`.

**Tech Stack:** Python 3 + PyYAML + pytest (via `uv run --with pyyaml --with pytest`), Node 20 (`node:test`, `node:crypto`), vanilla JS in the dashboard, Supabase REST (PostgREST) with RLS.

**Design:** `docs/plans/2026-11-30-idea-generator-dashboard-design.md`

**Constants used below**
- `SCRATCH` = `/Users/ramonvallejerajr/Library/Application Support/Claude/scratch-workspaces/551183cc-aace-4a20-ab33-7c5833729166/5029c7ab-0db7-4622-83a4-9bcc87ce70c7/scratch-2026-11-29-2cbb3d` (current idea-gen repo, branch `main`)
- `REPO` = `/Users/ramonvallejerajr/Developer/Ramon's AI Automation Portfolio` (branch `feat/idea-gen-dashboard`)
- Paths contain spaces and an apostrophe: always double-quote them.

---

### Task 1: Move idea-gen into this repo with its history

**Files:** brings in `idea-gen/**`, `docs/plans/2026-11-30-idea-generator-design.md`, `docs/plans/2026-11-30-idea-generator.md`; modify `.gitignore`.

**Step 1: Merge the scratch repo's history**
```bash
cd "$REPO"
git remote add ideagen "$SCRATCH"
git fetch ideagen main
git merge --allow-unrelated-histories --no-edit ideagen/main
```
Expected: a conflict only on `.gitignore` (both repos have one). Resolve by keeping this repo's `.gitignore` and appending the idea-gen lines:
```
# idea-gen
runs/
__pycache__/
.pytest_cache/
dashboard-src/
```
Then `git add .gitignore && git commit --no-edit`. Remove the remote: `git remote remove ideagen`.

**Step 2: Copy the two existing runs (ignored, not committed)**
```bash
mkdir -p "$REPO/runs" && cp -R "$SCRATCH/runs/"* "$REPO/runs/"
ls "$REPO/runs"   # 2026-11-30-dental-clinics  2026-11-30-indie-coffee-roasters
```

**Step 3: Re-point the installed skill**
```bash
ln -sfn "$REPO/idea-gen" ~/.claude/skills/idea-gen
test -f ~/.claude/skills/idea-gen/SKILL.md && echo OK
```

**Step 4: Run the skill's tests here**
Run: `cd "$REPO" && uv run --with pyyaml --with pytest pytest idea-gen/tests -q`
Expected: `78 passed`. `git status` shows no `runs/` or `dashboard-src/`.

---

### Task 2: `build_run_json.py` (TDD)

**Files:**
- Create: `idea-gen/scripts/build_run_json.py`
- Test: `idea-gen/tests/test_build_run_json.py`
- Modify: `idea-gen/SKILL.md` (step 6)

**Step 1: Write the failing test** — reuse the fixture style of `idea-gen/tests/test_build_report.py` (copy its `run` fixture and `_write` helper into the new test file; do not import across test files).
```python
import json, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest, yaml
from build_run_json import build, main, FORMAT

# ... copy SCORES, REASONS, _write and the `run` fixture from test_build_report.py ...

def test_shape_and_order(run):
    d = build(run)
    assert d["format"] == FORMAT == "idea-gen/run@1"
    assert d["run"] == "run" and d["intake"]["industry"] == "Pets & <Vets>"
    assert [f["id"] for f in d["findings"]] == ["S1", "S2"]
    assert [p["id"] for p in d["pains"]] == ["P1", "P2"] and d["selected_pains"] == ["P2"]
    assert [r["id"] for r in d["ranking"]] == ["I2", "I1"]          # judge order = rank
    assert d["ranking"][0]["total"] == 3.9 and set(d["ranking"][0]["scores"]) == set(SCORES)
    assert {i["id"]: i["title"] for i in d["ideas"]}["I2"] == "Top <one>"   # raw text, not escaped
    assert d["selected_ideas"] == ["I1", "I2"] and len(d["briefs"]) == 2

def test_main_writes_json(run, capsys):
    assert main(["build_run_json.py", str(run)]) == 0
    data = json.loads((run / "run.json").read_text(encoding="utf-8"))
    assert data["format"] == "idea-gen/run@1"

def test_main_error(run, capsys):
    (run / "05-briefs.md").unlink()
    assert main(["build_run_json.py", str(run)]) == 1
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("ERROR:")

@pytest.mark.parametrize("name", ["2026-11-30-dental-clinics", "2026-11-30-indie-coffee-roasters"])
def test_real_runs(name):
    real = pathlib.Path(__file__).parents[2] / "runs" / name
    if not real.exists():
        pytest.skip("real runs are local only")
    d = build(real)
    assert d["ranking"] and d["briefs"] and all(b["id"] in d["selected_ideas"] for b in d["briefs"])
```

**Step 2: Run it** — `uv run --with pyyaml --with pytest pytest idea-gen/tests/test_build_run_json.py -q` → FAIL (module missing).

**Step 3: Implement**
```python
# idea-gen/scripts/build_run_json.py
"""Write <run>/run.json for the dashboard's Ideas tab. Usage: build_run_json.py <run>"""
import datetime, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

FORMAT = "idea-gen/run@1"

def build(run):
    run = Path(run)
    intake = load_stage(run / "00-intake.md")[0]
    check = load_stage(run / "01-check.md")[0]
    diag = load_stage(run / "02-diagnose.md")[0]
    ideas = load_stage(run / "03-ideas.md")[0]
    judge = load_stage(run / "04-judge.md")[0]
    briefs = load_stage(run / "05-briefs.md")[0]
    return {
        "format": FORMAT,
        "run": run.name,
        "date": datetime.date.today().isoformat(),
        "intake": {k: intake.get(k) for k in ("industry", "idea_type", "region", "constraints")},
        "findings": check["items"],
        "pains": diag["items"],
        "selected_pains": diag.get("selected") or [],
        "ideas": ideas["items"],
        "ranking": [{k: i.get(k) for k in ("id", "total", "scores", "reasons")} for i in judge["items"]],
        "selected_ideas": judge.get("selected") or [],
        "briefs": briefs["items"],
    }

def main(argv):
    if len(argv) != 2:
        print("usage: build_run_json.py <run>")
        return 1
    try:
        data = build(argv[1])
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"ERROR: {type(e).__name__}: {e}")
        return 1
    path = Path(argv[1]) / "run.json"
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    print(path)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
```
(`default=str` covers YAML dates.)

**Step 4: Run all tests** → `82 passed` (78 + 4 new, the two real-run cases pass when `runs/` exists).

**Step 5: SKILL.md step 6** — after the `build_report.py` command line, add:
```
Then write the dashboard file with `uv run --with pyyaml python "<SKILL_DIR>/scripts/build_run_json.py" "<run>"` (writes `<run>/run.json`; import it in the dashboard's Ideas tab).
```
and in the final "Give the user the link and the run folder path" sentence add "and the run.json path".

**Step 6: Generate run.json for both real runs**, then commit:
```bash
for r in "$REPO"/runs/*/; do uv run --with pyyaml python idea-gen/scripts/build_run_json.py "$r"; done
git add idea-gen/scripts/build_run_json.py idea-gen/tests/test_build_run_json.py idea-gen/SKILL.md
git commit -m "feat(idea-gen): write run.json for the dashboard Ideas tab"
```

---

### Task 3: `scripts/seal-dashboard.mjs` (TDD)

**Files:**
- Create: `scripts/seal-dashboard.mjs`, `scripts/seal-dashboard.test.mjs`

Payload format (from the adapter in `public/dashboard/index.html`): text of `<script type="application/octet-stream" id="rv-payload">` = base64( iv[12] ‖ ciphertext ‖ tag[16] ), AES-256-GCM, key = 64 hex chars (`desk_keys.content_key`).

**Step 1: Failing test**
```js
// scripts/seal-dashboard.test.mjs  — run: node --test scripts/seal-dashboard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { seal, unseal, readPayload, writePayload } from "./seal-dashboard.mjs";

const key = randomBytes(32).toString("hex");
const page = (p) => `<html><body><script type="application/octet-stream" id="rv-payload">${p}</script></body></html>`;

test("round trip", () => {
  const src = "console.log('héllo <b>');";
  assert.equal(unseal(seal(src, key), key), src);
});
test("fresh iv each time", () => assert.notEqual(seal("x", key), seal("x", key)));
test("wrong key fails", () => assert.throws(() => unseal(seal("x", key), randomBytes(32).toString("hex"))));
test("bad key format rejected", () => assert.throws(() => seal("x", "abc"), /64 hex/));
test("read/write payload in page", () => {
  const html = writePayload(page("OLD"), "NEW");
  assert.equal(readPayload(html), "NEW");
  assert.throws(() => readPayload("<html></html>"), /rv-payload/);
});
```

**Step 2:** `node --test scripts/seal-dashboard.test.mjs` → FAIL (module missing).

**Step 3: Implement**
```js
// scripts/seal-dashboard.mjs
// Unseal / seal the dashboard app script in public/dashboard/index.html.
//   node scripts/seal-dashboard.mjs unseal   → dashboard-src/app.js (git-ignored)
//   node scripts/seal-dashboard.mjs seal     → re-encrypts dashboard-src/app.js into the page
// Key: DASHBOARD_CONTENT_KEY (64 hex chars, = desk_keys.content_key) from the env or .env.local.
// The key is never printed.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PAGE = join(ROOT, "public/dashboard/index.html");
const SRC = join(ROOT, "dashboard-src/app.js");
const RE = /(<script type="application\/octet-stream" id="rv-payload">)([\s\S]*?)(<\/script>)/;

function keyBytes(hex) {
  if (!/^[0-9a-fA-F]{64}$/.test(String(hex || "").trim())) throw new Error("DASHBOARD_CONTENT_KEY must be 64 hex characters");
  return Buffer.from(hex.trim(), "hex");
}
export function seal(text, hex) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyBytes(hex), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]).toString("base64");
}
export function unseal(b64, hex) {
  const all = Buffer.from(b64.trim(), "base64");
  const d = createDecipheriv("aes-256-gcm", keyBytes(hex), all.subarray(0, 12));
  d.setAuthTag(all.subarray(all.length - 16));
  return Buffer.concat([d.update(all.subarray(12, all.length - 16)), d.final()]).toString("utf8");
}
export function readPayload(html) {
  const m = html.match(RE);
  if (!m) throw new Error("no #rv-payload script in the page");
  return m[2];
}
export function writePayload(html, b64) {
  if (!RE.test(html)) throw new Error("no #rv-payload script in the page");
  return html.replace(RE, (_, a, __, c) => a + b64 + c);
}
function loadKey() {
  if (process.env.DASHBOARD_CONTENT_KEY) return process.env.DASHBOARD_CONTENT_KEY;
  const f = join(ROOT, ".env.local");
  if (existsSync(f)) {
    const m = readFileSync(f, "utf8").match(/^\s*DASHBOARD_CONTENT_KEY\s*=\s*"?([0-9a-fA-F]+)"?\s*$/m);
    if (m) return m[1];
  }
  throw new Error("DASHBOARD_CONTENT_KEY is not set (add it to .env.local)");
}
function cli(cmd) {
  const key = loadKey();
  if (cmd === "unseal") {
    mkdirSync(dirname(SRC), { recursive: true });
    writeFileSync(SRC, unseal(readPayload(readFileSync(PAGE, "utf8")), key));
    console.log("wrote dashboard-src/app.js");
  } else if (cmd === "seal") {
    const html = readFileSync(PAGE, "utf8");
    const src = readFileSync(SRC, "utf8");
    const out = writePayload(html, seal(src, key));
    if (unseal(readPayload(out), key) !== src) throw new Error("seal check failed");
    writeFileSync(PAGE, out);
    console.log("sealed dashboard-src/app.js into public/dashboard/index.html");
  } else {
    throw new Error("usage: node scripts/seal-dashboard.mjs unseal|seal");
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { cli(process.argv[2]); } catch (e) { console.error("ERROR: " + e.message); process.exit(1); }
}
```

**Step 4:** `node --test scripts/seal-dashboard.test.mjs` → 5 pass. Confirm `dashboard-src/` is in `.gitignore` (Task 1).

**Step 5: Commit** `git add scripts/seal-dashboard.mjs scripts/seal-dashboard.test.mjs && git commit -m "feat(dashboard): script to unseal and reseal the desk app"`

---

### Task 4: Supabase table `idea_runs`

**Files:** Modify `supabase/dashboard.sql` (append; follow the `desk_settings` block's style at lines ~73-94 and reuse `public.touch_updated_at()`).

**Step 1: Append**
```sql
-- Idea Generator runs (Ideas tab). One row per imported run.json; owner only.
create table if not exists public.idea_runs (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  run         text not null check (char_length(run) between 1 and 200),
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner, run)
);
alter table public.idea_runs enable row level security;
drop policy if exists "idea_runs select own" on public.idea_runs;
create policy "idea_runs select own" on public.idea_runs for select using (owner = (select auth.uid()));
drop policy if exists "idea_runs insert own" on public.idea_runs;
create policy "idea_runs insert own" on public.idea_runs for insert with check (owner = (select auth.uid()));
drop policy if exists "idea_runs update own" on public.idea_runs;
create policy "idea_runs update own" on public.idea_runs for update using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "idea_runs delete own" on public.idea_runs;
create policy "idea_runs delete own" on public.idea_runs for delete using (owner = (select auth.uid()));
drop trigger if exists idea_runs_touch on public.idea_runs;
create trigger idea_runs_touch before update on public.idea_runs for each row execute function public.touch_updated_at();
```
Check the existing file for the exact policy/trigger naming pattern and match it if it differs.

**Step 2: Commit** `git commit -am "feat(dashboard): idea_runs table for the Ideas tab"`. Applying it in the Supabase SQL editor is Ramon's step (note it in the final summary).

---

### Task 5: Adapter `ideas` collection

**Files:** Modify `public/dashboard/index.html` (adapter `<script>` after `/dashboard/config.js`, ~lines 1052-1302). Do not touch `#rv-payload` here.

**Step 1:** Add, next to the `engagements` object (keep `engagements` unchanged):
```js
  /* ---------- ideas: public.idea_runs (one row per imported run.json) ---------- */
  var ideaRows = [], ideaListeners = [], ideasLoaded = false;
  function ideaDoc(r) { return { id: r.id, run: r.run, data: r.data, createdAt: r.created_at }; }
  function emitIdeas() {
    var snap = { docs: ideaRows.map(function (d) { return { id: d.id, data: function () { var c = Object.assign({}, d); delete c.id; return c; } }; }),
                 metadata: { fromCache: false, hasPendingWrites: false } };
    ideaListeners.forEach(function (l) { try { l.next(snap); } catch (e) { console.error(e); } });
  }
  function loadIdeas() {
    return api("/rest/v1/idea_runs?select=id,run,data,created_at&order=created_at.desc").then(json).then(function (data) {
      ideaRows = (data || []).map(ideaDoc); ideasLoaded = true; emitIdeas();
    });
  }
  var ideas = {
    doc: function (id) {
      id = id || newId();
      return {
        id: id,
        set: function (body) {
          var row = { id: id, run: body.run, data: body.data };
          ideaRows = [ideaDoc(Object.assign({ created_at: new Date().toISOString() }, row))]
            .concat(ideaRows.filter(function (r) { return r.id !== id && r.run !== body.run; }));
          emitIdeas();
          return api("/rest/v1/idea_runs?on_conflict=owner,run", { method: "POST",
            headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify({ run: body.run, data: body.data }) }).then(function () { return loadIdeas(); });
        },
        delete: function () {
          ideaRows = ideaRows.filter(function (r) { return r.id !== id; }); emitIdeas();
          return api("/rest/v1/idea_runs?id=eq." + encodeURIComponent(id), { method: "DELETE" });
        }
      };
    },
    onSnapshot: function (next, err) {
      var l = { next: next }; ideaListeners.push(l);
      if (ideasLoaded) emitIdeas(); else loadIdeas().catch(function (e) { console.error(e); if (err) err(e); });
      return function () { ideaListeners = ideaListeners.filter(function (x) { return x !== l; }); };
    }
  };
```
Check how `api(path, opts)` passes headers in the existing `engagements` `set`/`update` and match it exactly (it may add auth and content-type itself).

**Step 2:** In `db.collection(name)` (~line 1229) add `if (name === "ideas") return ideas;` before the `throw`.

**Step 3:** Verify syntax: extract the adapter script and run `node --check` on it:
```bash
node -e 'const h=require("fs").readFileSync(process.argv[1],"utf8");const m=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)];require("fs").writeFileSync("/tmp/adapter.js",m[m.length-1][1])' "$REPO/public/dashboard/index.html" && node --check /tmp/adapter.js && echo OK
```

**Step 4: Commit** `git commit -am "feat(dashboard): adapter serves the ideas collection from idea_runs"`

---

### Task 6: Ideas tab in the app (needs Ramon's key)

**Gate:** `DASHBOARD_CONTENT_KEY` must be in `.env.local`. If `node scripts/seal-dashboard.mjs unseal` says it is not set, STOP and report back; do not guess or search for the key.

**Files:** Modify `dashboard-src/app.js` (git-ignored, from `unseal`). Locate anchors by identifier, not line number — this source is newer than the artifact (it has Projects and Calendar).

**Step 1:** `node scripts/seal-dashboard.mjs unseal` → `wrote dashboard-src/app.js`. Then find in it: the nav markup builder or static nav HTML (`data-tab="templates"`), the `VIEWS` array, `route(`, `renderAll(`, `enterView(`, `init(`, the icon sprite (`<symbol id="i-tp"`), `renderMatrix(`, `patch(`, `esc(`, `toast(`. Note: if the nav/sections HTML is not in `app.js` but in the page body of `public/dashboard/index.html`, add the nav link and section there instead.

**Step 2: Markup**
- Nav link after Templates: `<a href="#ideas" data-tab="ideas" title="Ideas"><svg class="i"><use href="#i-id"/></svg><span class="lbl">Ideas</span><span class="count" id="icount"></span></a>`
- Icon symbol, added to the sprite: `<symbol id="i-id" viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></symbol>`
- Section:
```html
<section id="v-ideas" hidden>
  <div class="ghead"><span class="eyebrow" data-rise>Idea Generator</span><h1 data-rise>Ideas</h1>
    <p data-rise>Runs from /idea-gen. Import a run.json, read the briefs, and send an idea to a client's Opportunity Matrix.</p>
    <div data-rise><button class="btn" id="ideaimport" type="button">Import run.json</button>
      <input type="file" id="ideafile" accept="application/json,.json" hidden></div></div>
  <div id="idealist" class="cards"></div>
  <div id="ideadetail" hidden></div>
</section>
```
Use only existing classes (`.ghead`, `.card`, `.tool`, `.panel`, `.btn`, `.pill`, `.seg`, `.empty`, `.fld`) so Wallpaper/Glass apply (they target these under `html.walled`). If `.cards` doesn't exist, use the grid class the Tools or Guides tab uses.

**Step 3: State, storage and import** (add near the engagements state)
```js
const IDEA_FORMAT="idea-gen/run@1",ILS="rv-ideas-v1";
let ideaRuns=[],ideasCol=null,ideaSel=null;
function ideasLocal(){ideaRuns=lsGet(ILS)||[];renderAll()}
function ideasInit(db){
  try{ideasCol=db&&db.collection("ideas")}catch(e){ideasCol=null}
  if(!ideasCol)return ideasLocal();
  ideasCol.onSnapshot(s=>{ideaRuns=s.docs.map(d=>({id:d.id,...d.data()}));renderAll()},e=>{console.error(e);ideasCol=null;ideasLocal()});
}
function checkRun(d){
  if(!d||d.format!==IDEA_FORMAT)return"This isn't an idea-gen run.json (format idea-gen/run@1).";
  for(const k of["run","intake","ranking","ideas","briefs","pains","findings"])if(!(k in d))return`run.json is missing "${k}".`;
  return"";
}
function importRun(file){
  file.text().then(t=>{let d;try{d=JSON.parse(t)}catch{return toast("That file isn't valid JSON.")}
    const bad=checkRun(d);if(bad)return toast(bad);
    const old=ideaRuns.find(r=>r.run===d.run);
    if(ideasCol){ideasCol.doc(old&&old.id).set({run:d.run,data:d}).then(()=>toast(old?"Run updated":"Run imported"),e=>{console.error(e);toast("Couldn't save the run.")})}
    else{const row={id:old?old.id:uid(),run:d.run,data:d,createdAt:new Date().toISOString()};ideaRuns=[row,...ideaRuns.filter(r=>r.run!==d.run)];lsSet(ILS,ideaRuns);renderAll();toast(old?"Run updated":"Run imported")}
  });
}
```
Call `ideasInit(db)` in `init()` right after the engagements collection is set up (and `ideasLocal()` in `startLocal`). Wire: `$("#ideaimport").onclick=()=>$("#ideafile").click(); $("#ideafile").onchange=e=>{const f=e.target.files[0];if(f)importRun(f);e.target.value=""}`.

**Step 4: Render**
```js
const CRIT=["demand","competition","effort","money","fit"];
function ideaTitle(d,id){return(d.ideas.find(i=>i.id===id)||{}).title||id}
function renderIdeas(){
  $("#icount").textContent=ideaRuns.length||"";
  const list=$("#idealist"),det=$("#ideadetail");
  const r=ideaRuns.find(x=>x.id===ideaSel);
  list.hidden=!!r;det.hidden=!r;
  if(!r){
    list.innerHTML=ideaRuns.length?ideaRuns.map(x=>{const d=x.data,top=d.ranking[0]||{};
      return`<button class="card" data-idearun="${esc(x.id)}" type="button"><b>${esc(d.intake.industry)}</b>
        <small>${esc(d.intake.idea_type)} · ${esc(d.date||"")}</small>
        <span>Top: ${esc(ideaTitle(d,top.id))} <span class="pill">${esc(top.total)}</span></span>
        <small>${d.ranking.length} ideas · ${d.briefs.length} briefs</small></button>`}).join("")
      :`<p class="empty">No runs yet. Run <code>/idea-gen</code> in Claude Code, then Import its run.json.</p>`;
    return;
  }
  const d=r.data,src=Object.fromEntries(d.findings.map(f=>[f.id,f.source]));
  const link=t=>esc(t).replace(/\b(S\d+)\b/g,(m,s)=>src[s]?`<a href="${esc(src[s])}" target="_blank" rel="noopener">${s}</a>`:s);
  const engOpts=engs.map(e=>`<option value="${esc(e.id)}">${esc(e.client)}${e.project?" · "+esc(e.project):""}</option>`).join("");
  det.innerHTML=`<p><button class="btn" data-ideaback type="button">← All runs</button>
      <button class="btn" data-ideadel="${esc(r.id)}" type="button">Remove run</button></p>
    <div class="ghead"><h2>${esc(d.intake.industry)}</h2><p>${esc(d.intake.idea_type)} · ${esc(d.intake.region)} · ${esc(d.intake.constraints)}</p></div>
    <div class="tool"><h3>Ranking</h3><div class="scroll"><table><thead><tr><th>#</th><th>Idea</th><th>Solves</th><th>Total</th>${CRIT.map(c=>`<th>${c}</th>`).join("")}<th></th></tr></thead><tbody>
      ${d.ranking.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(ideaTitle(d,x.id))}${d.selected_ideas.includes(x.id)?" ✓":""}</td>
        <td>${esc(((d.ideas.find(y=>y.id===x.id)||{}).solves||[]).join(", "))}</td><td>${esc(x.total)}</td>
        ${CRIT.map(c=>`<td>${esc(x.scores[c])}</td>`).join("")}
        <td>${engs.length?`<select data-ideaeng="${esc(x.id)}" aria-label="Add to engagement"><option value="">Add to…</option>${engOpts}</select>`:""}</td></tr>`).join("")}
    </tbody></table></div></div>
    ${d.briefs.map(b=>`<article class="card"><h3>${esc(ideaTitle(d,b.id))} <small>${esc(b.id)}</small></h3>
      ${["problem","solution","mvp","first_customers","risks"].map(k=>`<h4>${k.replace("_"," ")}</h4><p>${link(b[k]).replace(/\n/g,"<br>")}</p>`).join("")}
      <h4>Next 3 steps</h4><ol>${b.next_steps.map(s=>`<li>${link(s)}</li>`).join("")}</ol></article>`).join("")}
    <div class="tool"><h3>Pain points</h3><ul>${d.pains.map(p=>`<li><b>${esc(p.id)}</b>${d.selected_pains.includes(p.id)?" ✓":""} ${esc(p.pain)} <span class="pill">${esc(p.severity)}</span> ${p.evidence.map(link).join(" ")}</li>`).join("")}</ul></div>
    <div class="tool"><h3>Sources</h3><ol>${d.findings.map(f=>`<li>${esc(f.finding)} <a href="${esc(f.source)}" target="_blank" rel="noopener">${esc(f.source)}</a></li>`).join("")}</ol></div>`;
}
```
Escaping rule: every value from a run goes through `esc()` before it joins HTML; `link()` escapes first, then only adds anchors for `S#` ids found in `findings`. Hrefs come only from `findings[].source` / `f.source` and must start with `http` — add `/^https?:\/\//.test(u)` guards and render plain text otherwise.

**Step 5: Add to engagement and navigation** (in the existing click/change delegates, or add new ones):
```js
function ideaToOpp(d,id){
  const x=d.ranking.find(r=>r.id===id),s=x.scores,clamp=n=>Math.max(1,Math.min(5,Math.round(n)));
  return{name:ideaTitle(d,id),hrs:0,imp:clamp((s.demand+s.money)/2),dif:clamp(6-s.effort),con:clamp(s.fit)};
}
// change on [data-ideaeng]: const e=engById(sel.value); if(!e)return;
//   patch({opps:[...(e.opps||[]),ideaToOpp(r.data,sel.dataset.ideaeng)]},e.id); toast(`Added to ${e.client}'s Opportunity Matrix`); sel.value="";
// click [data-idearun] → ideaSel=id; renderIdeas(); click [data-ideaback] → ideaSel=null; renderIdeas();
// click [data-ideadel] → confirm with the app's own dialog pattern if one exists, else a second click ("Click again to remove"); then
//   ideasCol ? ideasCol.doc(id).delete() : (ideaRuns=ideaRuns.filter(r=>r.id!==id), lsSet(ILS,ideaRuns)); ideaSel=null; renderAll();
```
Check `patch(fields,id)` really accepts the engagement id as 2nd arg (it does in the artifact: `patch(fields,id?)`); if not, switch `curId` to it first like the engagement picker does.

**Step 6: Router hooks** — add `"ideas"` to `VIEWS`; in `route()` and `renderAll()` add `if(v==="ideas")renderIdeas();` beside the other per-view calls; in `enterView` add `"ideas"` to the list that observes `.gcard,.tcard` (or `$$(".card",root).forEach(el=>io.observe(el))`).

**Step 7: Syntax check** — `node --check dashboard-src/app.js` → no output.

---

### Task 7: Seal, preview and verify

**Step 1:** `node scripts/seal-dashboard.mjs seal` → `sealed ...`; then `node scripts/seal-dashboard.mjs unseal` and `git diff --stat` shows only `public/dashboard/index.html` changed (payload + adapter).

**Step 2:** Start the site with the repo's dev server (`pnpm dev`, via the preview tool's launch config) and open `/login`. Ramon signs in himself — never type the password. Then open `/dashboard#ideas`:
- Empty state shows; Import `runs/2026-11-30-dental-clinics/run.json`, then the coffee one → two cards (requires Task 4's SQL applied; if `idea_runs` doesn't exist yet the toast says the save failed — report that rather than working around it).
- Open a run: ranking table, briefs with working S# links, pain points, sources.
- Add an idea to a test engagement → toast; Opportunity Matrix tab shows the new row in the right quadrant.
- Settings → change wallpaper and glass → the Ideas view follows.
- Projects and Calendar tabs still work.

**Step 3: Commit** `git add public/dashboard/index.html && git commit -m "feat(dashboard): Ideas tab for idea-gen runs"`. Never `git add dashboard-src`.
