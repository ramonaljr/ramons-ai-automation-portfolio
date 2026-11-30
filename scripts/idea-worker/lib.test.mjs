import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, existsSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { advance, realExec, gateFor, claudeArgs, cleanEnv, models, agentDefs, parseClaudeJson, sessionStore, writeModels, SKILL_DIR, REPO } from "./lib.mjs";

const FIX = fileURLToPath(new URL("./fixtures/", import.meta.url));
const MAP = { diagnose: "02-diagnose.md", ideate: "03-ideas.md", judge: "04-judge.md", refine: "05-briefs.md" };

// fake claude: reads the stage from the prompt and copies the fixture file into the run dir
function fakeExec(calls, { failValidateOnce = false, cwds = [] } = {}) {
  let failed = false;
  return async (cmd, args, opts) => {
    if (cmd !== "claude") return realExec(cmd, args, opts);
    const prompt = args[args.indexOf("-p") + 1];
    calls.push(prompt); cwds.push(opts.cwd);
    const stage = prompt.match(/stages\/(\w+)\.md/)[1];
    const angle = (prompt.match(/ANGLE: (\w+)/) || [])[1];
    if (stage === "check") cpSync(join(FIX, `check-${angle}.yaml`), join(opts.cwd, `check-${angle}.yaml`));
    else if (failValidateOnce && stage === "ideate" && !failed) { failed = true; writeFileSync(join(opts.cwd, "03-ideas.md"), "---\nstage: ideas\nitems: []\n---\n"); }
    else cpSync(join(FIX, MAP[stage]), join(opts.cwd, MAP[stage]));
    return { code: 0, stdout: "written", stderr: "" };
  };
}

function fakeDb(row) {
  const rows = new Map([[row.id, { log: [], ...row }]]);
  const match = (r, f) => f.startsWith("eq.") ? r.status === f.slice(3) : r.status !== f.slice(4);
  return {
    rows, writes: [],
    get: async (id) => rows.get(id) ?? null,
    update: async (id, f) => { rows.set(id, { ...rows.get(id), ...f }); return rows.get(id); },
    updateIf: async (id, filter, f) => {
      const r = rows.get(id);
      if (!r || !match(r, filter)) return null;
      rows.set(id, { ...r, ...f }); return rows.get(id);
    },
  };
}

function setup(extra = {}) {
  const runsDir = mkdtempSync(join(tmpdir(), "runs-"));
  const row = { id: "r1", run: "2026-11-30-test", status: "running",
    input: { text: "Dental clinics", mode: "industry", idea_type: "automation", region: "US", constraints: "" }, ...extra };
  return { runsDir, row, db: fakeDb(row) };
}

// drive a run to gate 1 and answer it; returns deps for the next advance
async function toGate2(ctx, calls) {
  const deps = { db: ctx.db, exec: fakeExec(calls), runsDir: ctx.runsDir, log() {} };
  await advance(ctx.row, deps);
  const pains = ctx.db.rows.get("r1").data.pains.map(p => p.id).slice(0, 2);
  await ctx.db.update("r1", { status: "running", answer: { ids: pains } });
  await advance({ ...ctx.db.rows.get("r1"), status: "answered" }, deps);
  return deps;
}

test("claudeArgs: locked down, path-scoped, no Bash, no MCP, no user settings", () => {
  const run = "/tmp/x/runs/2026-11-30-t";
  const a = claudeArgs("hello", "sonnet", run);
  assert.equal(a[0], "-p"); assert.equal(a[1], "hello");
  assert.equal(a[a.indexOf("--model") + 1], "sonnet");
  assert.equal(a[a.indexOf("--permission-mode") + 1], "acceptEdits");
  assert.ok(!a.includes("--add-dir"));
  const after = (flag) => { const i = a.indexOf(flag) + 1; const out = []; for (let j = i; j < a.length && !a[j].startsWith("--"); j++) out.push(a[j]); return out; };
  const tools = after("--tools"), allowed = after("--allowedTools"), denied = after("--disallowedTools");
  assert.ok(!tools.some(t => /bash/i.test(t)) && !allowed.some(t => /bash/i.test(t)), "no Bash anywhere");
  assert.ok(!tools.some(t => /^(glob|grep)$/i.test(t)));
  for (const t of allowed.filter(t => /^(Read|Write|Edit)\b/.test(t))) assert.match(t, /^(Read|Write|Edit)\(\/\/.+\/\*\*\)$/, `scoped: ${t}`);
  for (const bare of ["Read", "Write", "Edit"]) assert.ok(!allowed.includes(bare), `unscoped ${bare}`);
  assert.ok(allowed.includes(`Read(//${run.slice(1)}/**)`) && allowed.includes(`Edit(//${run.slice(1)}/**)`));
  assert.ok(allowed.includes(`Read(//${SKILL_DIR.slice(1)}/stages/**)`));
  assert.ok(denied.some(d => d.startsWith("Read(") && d.includes(".env")) && denied.includes("Read(~/.ssh/**)"));
  for (const h of ["localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254"]) assert.ok(denied.includes(`WebFetch(domain:${h})`), h);
  assert.ok(denied.some(d => d.startsWith("Edit(") && d.includes(SKILL_DIR.slice(1))));
  assert.equal(a[a.indexOf("--setting-sources") + 1], "");
  assert.ok(a.includes("--strict-mcp-config"));
  assert.equal(a[a.indexOf("--mcp-config") + 1], '{"mcpServers":{}}');
});

test("cleanEnv keeps only the whitelist and drops secrets", () => {
  const e = cleanEnv({ PATH: "/bin", HOME: "/h", SUPABASE_SERVICE_ROLE_KEY: "k", NEXT_PUBLIC_SUPABASE_URL: "u", IDEA_OWNER_ID: "o", RANDOM: "x", ANTHROPIC_API_KEY: "a" });
  assert.deepEqual(Object.keys(e).sort(), ["ANTHROPIC_API_KEY", "HOME", "PATH"]);
});

test("realExec: abort kills the whole process group, even when SIGTERM is trapped", async () => {
  const ac = new AbortController();
  const t0 = Date.now();
  setTimeout(() => ac.abort(), 150);
  const r = await realExec("sh", ["-c", "trap '' TERM; (trap '' TERM; while :; do sleep 1; done) & while :; do sleep 1; done"], { signal: ac.signal, killGraceMs: 200 });
  assert.ok(Date.now() - t0 < 5000);
  assert.notEqual(r.code, 0);
});

test("realExec: timeout gives code 124 and a message", async () => {
  const r = await realExec("sh", ["-c", "trap '' TERM; while :; do sleep 1; done"], { timeoutMs: 150, killGraceMs: 200 });
  assert.equal(r.code, 124); assert.match(r.stderr, /timed out after/);
});

test("realExec: output is capped to the last 1 MB", async () => {
  const r = await realExec("sh", ["-c", "i=0; while [ $i -lt 40 ]; do head -c 100000 /dev/zero | tr '\\0' a; i=$((i+1)); done; echo END"]);
  assert.equal(r.code, 0);
  assert.ok(r.stdout.length <= 1024 * 1024); assert.ok(r.stdout.trimEnd().endsWith("END"));
});

test("realExec: a missing command resolves instead of hanging", async () => {
  const r = await realExec("definitely-not-a-command-xyz", []);
  assert.equal(r.code, 1);
});

test("runs to gate 1 and stops waiting", async () => {
  const { runsDir, row, db } = setup(); const calls = []; const cwds = [];
  await advance(row, { db, exec: fakeExec(calls, { cwds }), runsDir, log() {} });
  const r = db.rows.get("r1");
  assert.equal(r.status, "waiting_gate1");
  assert.deepEqual(r.gate, { kind: "pains" });
  assert.equal(calls.filter(p => p.includes("stages/check.md")).length, 3);
  assert.ok(r.data.findings.length > 0 && r.data.partial === true);
  // the three check angles share one cwd: the run folder
  assert.equal(new Set(cwds).size, 1); assert.equal(cwds[0], join(runsDir, row.run));
});

test("gate answers carry the run to done", async () => {
  const ctx = setup(); const { db } = ctx; const calls = [];
  const deps = await toGate2(ctx, calls);
  assert.equal(db.rows.get("r1").status, "waiting_gate2");
  const ideas = db.rows.get("r1").data.ranking.map(i => i.id).slice(0, 2);
  await db.update("r1", { status: "running", answer: { ids: ideas } });
  await advance({ ...db.rows.get("r1"), status: "answered" }, deps);
  const r = db.rows.get("r1");
  assert.equal(r.status, "done"); assert.strictEqual(r.data.partial, false);
  assert.deepEqual(r.data.selected_ideas, ideas);
});

test("a stage that fails validation is retried once with the errors", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const deps = { db, exec: fakeExec(calls, { failValidateOnce: true }), runsDir, log() {} };
  await advance(row, deps);
  await db.update("r1", { status: "running", answer: { ids: db.rows.get("r1").data.pains.map(p => p.id).slice(0, 2) } });
  await advance({ ...db.rows.get("r1"), status: "answered" }, deps);
  assert.equal(calls.filter(p => p.includes("stages/ideate.md")).length, 2);
  assert.match(calls.find(p => p.includes("validator reported")), /ideate/);
});

test("cancelled between stages stops cleanly: nothing after the check stage runs", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const exec = fakeExec(calls);
  const wrapped = async (c, a, o) => { const r = await exec(c, a, o); if (a.some?.(x => String(x).endsWith("merge_check.py"))) await db.update("r1", { status: "cancelled" }); return r; };
  await advance(row, { db, exec: wrapped, runsDir, log() {} });
  assert.equal(db.rows.get("r1").status, "cancelled");
  assert.equal(calls.length, 3);
  assert.ok(!existsSync(join(runsDir, row.run, "02-diagnose.md")));
  assert.equal(db.rows.get("r1").error, undefined);
});

test("cancel before the check stage starts: no claude call at all", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const exec = fakeExec(calls);
  const wrapped = async (c, a, o) => { if (a.some?.(x => String(x).endsWith("next_stage.py")) && existsSync(join(o.cwd, "00-intake.md"))) await db.update("r1", { status: "cancelled" }); return exec(c, a, o); };
  await advance(row, { db, exec: wrapped, runsDir, log() {} });
  assert.equal(calls.length, 0); assert.equal(db.rows.get("r1").status, "cancelled");
});

test("race: a cancel the worker has not noticed is never overwritten", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  // the worker's reads are stale (always "running") but the row is really cancelled
  db.get = async () => ({ id: "r1", status: "running" });
  await db.update("r1", { status: "cancelled" });
  const before = JSON.stringify(db.rows.get("r1"));
  await advance(row, { db, exec: fakeExec(calls), runsDir, log() {} });
  assert.equal(db.rows.get("r1").status, "cancelled");
  assert.equal(JSON.stringify(db.rows.get("r1")), before, "row untouched");
});

test("race: a stage finishing after a cancel cannot move the row to a gate or failed", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const exec = fakeExec(calls);
  db.get = async () => ({ id: "r1", status: "running" });
  const wrapped = async (c, a, o) => { const r = await exec(c, a, o); if (c === "claude") await db.update("r1", { status: "cancelled" }); return r; };
  await advance(row, { db, exec: wrapped, runsDir, log() {} });
  assert.equal(db.rows.get("r1").status, "cancelled");
  assert.ok(!db.rows.get("r1").error);
});

test("a deleted row counts as cancelled", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  db.rows.delete("r1");
  await advance(row, { db, exec: fakeExec(calls), runsDir, log() {} });
  assert.equal(calls.length, 0);
});

test("worker shutdown kills the child, re-queues the run and logs it", async () => {
  const { runsDir, row, db } = setup(); const sd = new AbortController(); let killed = false;
  const exec = (c, a, o) => c === "claude"
    ? new Promise(res => { o.signal.addEventListener("abort", () => { killed = true; res({ code: 143, stdout: "", stderr: "" }); }); setTimeout(() => sd.abort(), 20); })
    : realExec(c, a, o);
  await advance(row, { db, exec, runsDir, log() {}, signal: sd.signal });
  assert.ok(killed);
  const r = db.rows.get("r1");
  assert.equal(r.status, "queued");
  assert.ok(r.log.some(l => /re-queued/.test(l.msg)));
  assert.ok(!r.error);
});

test("check stage: the first failing angle aborts its siblings", async () => {
  const { runsDir, row, db } = setup(); let aborted = 0;
  const exec = (c, a, o) => {
    if (c !== "claude") return realExec(c, a, o);
    if (a[1].includes("ANGLE: market")) return Promise.resolve({ code: 1, stdout: "", stderr: "boom" });
    return new Promise(res => o.signal.addEventListener("abort", () => { aborted++; res({ code: 143, stdout: "", stderr: "" }); }));
  };
  await advance(row, { db, exec, runsDir, log() {} });
  assert.equal(aborted, 2);
  assert.equal(db.rows.get("r1").status, "failed");
  assert.match(db.rows.get("r1").error, /boom/);
});

test("invalid run names are rejected before touching the disk", async () => {
  const { runsDir, row, db } = setup({ run: "../../etc" });
  await advance(row, { db, exec: fakeExec([]), runsDir, log() {} });
  assert.equal(db.rows.get("r1").status, "failed");
  assert.equal(readdirSync(runsDir).length, 0);
});

test("error text is stripped of control characters and truncated", async () => {
  const { runsDir, row, db } = setup();
  const exec = async (c, a, o) => c === "claude" ? { code: 1, stdout: "", stderr: "x\u0007\u001b[31m" + "y".repeat(5000) } : realExec(c, a, o);
  await advance(row, { db, exec, runsDir, log() {} });
  const e = db.rows.get("r1").error;
  assert.ok(e.length <= 1000); assert.ok(!/[\u0000-\u001f]/.test(e));
});

test("cancel during a running stage aborts the child", async () => {
  const { runsDir, row, db } = setup();
  let aborted = false;
  const exec = (c, a, o) => c === "claude"
    ? new Promise(res => { o.signal.addEventListener("abort", () => { aborted = true; res({ code: 1, stdout: "", stderr: "killed" }); });
        setTimeout(() => db.update("r1", { status: "cancelled" }), 20); })
    : realExec(c, a, o);
  await advance(row, { db, exec, runsDir, log() {}, cancelPollMs: 10 });
  assert.ok(aborted);
  assert.equal(db.rows.get("r1").status, "cancelled");
  assert.equal(db.rows.get("r1").error, undefined);
});

test("claude failing marks the run failed with a message", async () => {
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

test("an empty answer puts the gate back instead of failing the run", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const deps = { db, exec: fakeExec(calls), runsDir, log() {} };
  await advance(row, deps);
  await db.update("r1", { status: "running", answer: { ids: [] }, gate: null });
  await advance({ ...db.rows.get("r1"), status: "answered" }, deps);
  const r = db.rows.get("r1");
  assert.equal(r.status, "waiting_gate1");
  assert.deepEqual(r.gate, { kind: "pains" });
  assert.equal(r.answer, null);
  assert.ok(!r.error);
  assert.match(r.log.at(-1).msg, /no pains were selected/);
  assert.equal(calls.filter(p => p.includes("stages/ideate.md")).length, 0);
});

test("an unknown id also puts the gate back, and a later good answer continues", async () => {
  const { runsDir, row, db } = setup();
  const deps = { db, exec: fakeExec([]), runsDir, log() {} };
  await advance(row, deps);
  await db.update("r1", { status: "running", answer: { ids: ["P99"] } });
  await advance({ ...db.rows.get("r1"), status: "answered" }, deps);
  assert.equal(db.rows.get("r1").status, "waiting_gate1");
  assert.match(db.rows.get("r1").log.at(-1).msg, /unknown ids: P99/);
  await db.update("r1", { status: "running", answer: { ids: ["P1", "P2"] } });
  await advance({ ...db.rows.get("r1"), status: "answered" }, deps);
  assert.equal(db.rows.get("r1").status, "waiting_gate2");
});

test("answer already applied before a crash is logged as applied, not discarded", async () => {
  const ctx = setup(); const { db } = ctx; const deps = await toGate2(ctx, []);
  const ideas = db.rows.get("r1").data.ranking.map(i => i.id).slice(0, 2);
  await db.update("r1", { status: "running", answer: { ids: ideas } });
  await advance({ ...db.rows.get("r1"), status: "answered" }, deps);
  assert.equal(db.rows.get("r1").status, "done");
  // crash after select_ids wrote `selected` but before the row update: row still says answered
  await db.update("r1", { status: "running", answer: { ids: ideas } });
  await advance({ ...db.rows.get("r1"), status: "answered" }, deps);
  assert.ok(db.rows.get("r1").log.some(l => /answer already applied/.test(l.msg)));
  assert.ok(!db.rows.get("r1").log.some(l => /discarded/.test(l.msg)));
});

test("resume re-validates the latest stage file and re-runs the stage if it is invalid", async () => {
  const ctx = setup(); const { db, runsDir, row } = ctx; const calls = [];
  const deps = await toGate2(ctx, calls);
  assert.equal(db.rows.get("r1").status, "waiting_gate2");
  // simulate a crash after claude wrote a bad 04-judge.md but before validation
  const judgeFile = join(runsDir, row.run, "04-judge.md");
  writeFileSync(judgeFile, "---\nstage: judge\nitems:\n- id: I5\n---\n");
  const before = calls.filter(p => p.includes("stages/judge.md")).length;
  // a worker restart re-queues the row as running
  await db.update("r1", { status: "running", gate: null });
  await advance(db.rows.get("r1"), deps);
  assert.equal(calls.filter(p => p.includes("stages/judge.md")).length, before + 1);
  assert.ok(readdirSync(join(runsDir, row.run)).some(f => f.startsWith("04-judge.md.invalid-")), "bad file kept aside");
  assert.equal(db.rows.get("r1").status, "waiting_gate2");
  // the re-run judge file is valid and scored again
  assert.match(readFileSync(judgeFile, "utf8"), /total:/);
  assert.ok(db.rows.get("r1").data.ranking.every(i => typeof i.total === "number"));
});

test("resume leaves a valid latest stage file alone", async () => {
  const ctx = setup(); const { db } = ctx; const calls = [];
  const deps = await toGate2(ctx, calls);
  const n = calls.length;
  await db.update("r1", { status: "running", gate: null });
  await advance(db.rows.get("r1"), deps);
  assert.equal(calls.length, n);
  assert.equal(db.rows.get("r1").status, "waiting_gate2");
});

test("gateFor names what each gate picks", () => {
  assert.deepEqual(gateFor("gate1"), { kind: "pains" });
  assert.deepEqual(gateFor("gate2"), { kind: "ideas" });
  assert.ok(existsSync(FIX));
});

test("resume: a validator crash fails the run and leaves every file in place", async () => {
  const ctx = setup(); const { db, runsDir, row } = ctx; const calls = [];
  const deps = await toGate2(ctx, calls);
  const before = readdirSync(join(runsDir, row.run)).sort();
  await db.update("r1", { status: "running", gate: null });
  const exec = async (c, a, o) => a.some?.(x => String(x).endsWith("validate_stage.py")) ? { code: 2, stdout: "", stderr: "Traceback boom" } : deps.exec(c, a, o);
  await advance(db.rows.get("r1"), { ...deps, exec });
  assert.equal(db.rows.get("r1").status, "failed");
  assert.deepEqual(readdirSync(join(runsDir, row.run)).sort(), before);
});

test("resume: a sibling-file error does not move the file aside", async () => {
  const ctx = setup(); const { db, runsDir, row } = ctx; const calls = [];
  const deps = await toGate2(ctx, calls);
  const before = readdirSync(join(runsDir, row.run)).sort();
  await db.update("r1", { status: "running", gate: null });
  const exec = async (c, a, o) => a.some?.(x => String(x).endsWith("validate_stage.py")) ? { code: 1, stdout: "ERROR: sibling file 03-ideas.md is invalid (not your file): x\n", stderr: "" } : deps.exec(c, a, o);
  await advance(db.rows.get("r1"), { ...deps, exec });
  assert.equal(db.rows.get("r1").status, "failed");
  assert.deepEqual(readdirSync(join(runsDir, row.run)).sort(), before);
});

test("select_ids crashing (not a clean ERROR verdict) fails the run instead of re-asking", async () => {
  const { runsDir, row, db } = setup();
  const deps = { db, exec: fakeExec([]), runsDir, log() {} };
  await advance(row, deps);
  await db.update("r1", { status: "running", answer: { ids: ["P1"] } });
  const exec = async (c, a, o) => a.some?.(x => String(x).endsWith("select_ids.py")) ? { code: 2, stdout: "", stderr: "Traceback boom" } : deps.exec(c, a, o);
  await advance({ ...db.rows.get("r1"), status: "answered" }, { ...deps, exec });
  assert.equal(db.rows.get("r1").status, "failed");
});

test("resume: an Errno line is an I/O error, not a verdict; the file stays", async () => {
  const ctx = setup(); const { db, runsDir, row } = ctx;
  const deps = await toGate2(ctx, []);
  const before = readdirSync(join(runsDir, row.run)).sort();
  await db.update("r1", { status: "running", gate: null });
  const exec = async (c, a, o) => a.some?.(x => String(x).endsWith("validate_stage.py")) ? { code: 1, stdout: "ERROR: [Errno 5] Input/output error: 'x'\n", stderr: "" } : deps.exec(c, a, o);
  await advance(db.rows.get("r1"), { ...deps, exec });
  assert.equal(db.rows.get("r1").status, "failed");
  assert.deepEqual(readdirSync(join(runsDir, row.run)).sort(), before);
});

const UUID = "123e4567-e89b-42d3-a456-426614174000";

test("claudeArgs: default case is the full lockdown array plus json output", () => {
  const run = "/tmp/x/runs/2026-11-30-t";
  const abs = (p) => "//" + p.slice(1);
  assert.deepEqual(claudeArgs("hi", "sonnet", run), ["-p", "hi", "--model", "sonnet", "--permission-mode", "acceptEdits",
    "--tools", "Read", "Write", "Edit", "WebSearch", "WebFetch",
    "--allowedTools", `Read(${abs(run)}/**)`, `Read(${abs(SKILL_DIR)}/stages/**)`, `Edit(${abs(run)}/**)`, "WebSearch", "WebFetch",
    "--disallowedTools", `Read(${abs(REPO)}/**/.env*)`, `Read(${abs(REPO)}/.env*)`, "Read(~/.ssh/**)", "WebFetch(domain:localhost)", "WebFetch(domain:127.0.0.1)", "WebFetch(domain:0.0.0.0)", "WebFetch(domain:169.254.169.254)", `Edit(${abs(SKILL_DIR)}/**)`, `Edit(${abs(REPO)}/**/.env*)`,
    "--setting-sources", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--output-format", "json"]);
});

test("claudeArgs: agents add Agent to both lists and --agents JSON, never Bash", () => {
  const agents = { reader: { description: "d", prompt: "p", tools: ["Read"], model: "haiku" } };
  const a = claudeArgs("hi", "opus", "/tmp/r/2026-11-30-t", { agents, sessionId: UUID });
  const after = (flag) => { const out = []; for (let j = a.indexOf(flag) + 1; j < a.length && !a[j].startsWith("--"); j++) out.push(a[j]); return out; };
  assert.ok(after("--tools").includes("Agent") && after("--allowedTools").includes("Agent"));
  assert.deepEqual(JSON.parse(a[a.indexOf("--agents") + 1]), agents);
  assert.equal(a[a.indexOf("--session-id") + 1], UUID);
  assert.ok(!after("--tools").some(t => /bash/i.test(t)) && !after("--allowedTools").some(t => /bash/i.test(t)));
  assert.ok(!claudeArgs("hi", "opus", "/tmp/r/x").includes("Agent"));
  assert.equal(claudeArgs("hi", "opus", "/tmp/r/x", { resume: UUID }).at(-1), UUID);
});

test("claudeArgs: bad uuid or both sessionId and resume throw", () => {
  assert.throws(() => claudeArgs("p", "m", "/tmp/r", { sessionId: "nope" }));
  assert.throws(() => claudeArgs("p", "m", "/tmp/r", { resume: "--x" }));
  assert.throws(() => claudeArgs("p", "m", "/tmp/r", { sessionId: UUID, resume: UUID }));
});

test("models: defaults, overrides, IDEA_MODEL fallback, rejects bad values", () => {
  assert.deepEqual(models({}), { orch: "opus", work: "sonnet", light: "haiku", orchFallback: "sonnet" });
  assert.equal(models({ IDEA_MODEL: "claude-x.1" }).work, "claude-x.1");
  assert.equal(models({ IDEA_MODEL: "a", IDEA_WORKER_MODEL: "b" }).work, "b");
  const m = models({ IDEA_ORCHESTRATOR_MODEL: "opus; rm", IDEA_LIGHT_MODEL: "Haiku", IDEA_ORCHESTRATOR_FALLBACK: "fable" });
  assert.equal(m.orch, "opus"); assert.equal(m.light, "haiku"); assert.equal(m.orchFallback, "fable");
});

test("agentDefs: strips Bash and Agent, substitutes models", () => {
  const m = { orch: "o", work: "W", light: "L", orchFallback: "f" };
  const out = agentDefs({
    a: { description: "d", tools: ["Read", "Bash", "Agent", "WebFetch", "Grep"], model: "${IDEA_WORKER_MODEL}" },
    b: { description: "d", tools: ["Read"], model: "${IDEA_LIGHT_MODEL}" },
    c: { description: "d", tools: ["Write"], model: "opus" },
  }, m);
  assert.deepEqual(out.a.tools, ["Read", "WebFetch"]); assert.equal(out.a.model, "W");
  assert.deepEqual(out.b.tools, ["Read"]); assert.equal(out.b.model, "L");
  assert.equal(out.c.model, "opus");
});

test("parseClaudeJson: normal, is_error, limits, garbage", () => {
  const ok = parseClaudeJson(JSON.stringify({ type: "result", is_error: false, result: "done", session_id: UUID }));
  assert.deepEqual(ok, { sessionId: UUID, isError: false, result: "done", limited: false, resetAt: null });
  const bad = parseClaudeJson(JSON.stringify({ is_error: true, result: "boom", session_id: UUID }));
  assert.equal(bad.isError, true); assert.equal(bad.limited, false);
  const now = new Date(2026, 10, 30, 10, 0, 0);
  const l1 = parseClaudeJson(JSON.stringify({ is_error: true, result: "You've hit your session limit · resets 3pm", session_id: UUID }), now);
  assert.equal(l1.limited, true); assert.equal(l1.resetAt, new Date(2026, 10, 30, 15, 0, 0).toISOString());
  const l2 = parseClaudeJson(JSON.stringify({ is_error: true, result: "Usage limit reached, resets at 09:30" }), now);
  assert.equal(l2.resetAt, new Date(2026, 10, 31, 9, 30, 0).toISOString());
  const l3 = parseClaudeJson(JSON.stringify({ is_error: true, result: "You've hit your weekly limit" }), now);
  assert.equal(l3.limited, true); assert.equal(l3.resetAt, null);
  const g = parseClaudeJson("Error: rate limit exceeded\nnot json");
  assert.equal(g.isError, true); assert.equal(g.limited, true); assert.match(g.result, /not json/);
  const g2 = parseClaudeJson("x".repeat(500));
  assert.equal(g2.result.length, 300); assert.equal(g2.limited, false);
});

test("sessionStore: round-trip and corrupt file", () => {
  const d = mkdtempSync(join(tmpdir(), "sess-"));
  const s = sessionStore(d);
  assert.equal(s.get("check"), undefined);
  s.set("check", UUID); s.set("judge", "b");
  assert.equal(sessionStore(d).get("check"), UUID); assert.equal(sessionStore(d).get("judge"), "b");
  assert.deepEqual(readdirSync(d).filter(f => f.endsWith(".tmp")), []);
  writeFileSync(join(d, ".sessions.json"), "{not json");
  assert.equal(s.get("check"), undefined);
  s.set("x", "y"); assert.equal(s.get("x"), "y");
});

test("writeModels writes models.yaml", () => {
  const d = mkdtempSync(join(tmpdir(), "mod-"));
  writeModels(d, { orch: "opus", work: "sonnet", light: "haiku" });
  assert.equal(readFileSync(join(d, "models.yaml"), "utf8"), "orchestrator: opus\nworker: sonnet\nlight: haiku\n");
});

test("agentDefs: throws on empty/missing tools and bad names", () => {
  assert.throws(() => agentDefs({ a: { tools: ["Bash"] } }), /agentDefs: agent a has no allowed tools/);
  assert.throws(() => agentDefs({ a: { description: "d" } }), /has no allowed tools/);
  assert.throws(() => agentDefs({ "Bad Name": { tools: ["Read"] } }), /bad agent name/);
});

test("parseClaudeJson: limit wording only counts on failed calls", () => {
  const ok = parseClaudeJson(JSON.stringify({ is_error: false, result: "Stripe enforces a rate limit", session_id: UUID }));
  assert.equal(ok.limited, false); assert.equal(ok.resetAt, null);
  const now = new Date(2026, 10, 30, 10, 0, 0);
  const l = parseClaudeJson(JSON.stringify({ is_error: true, result: "You've hit your session limit · resets 3pm" }), now);
  assert.equal(l.limited, true); assert.equal(l.resetAt, new Date(2026, 10, 30, 15, 0, 0).toISOString());
});
