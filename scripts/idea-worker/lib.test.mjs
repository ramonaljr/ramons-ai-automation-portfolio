import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { advance, realExec, gateFor, claudeArgs, SKILL_DIR } from "./lib.mjs";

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

// drive a run to gate 1 and answer it; returns deps for the next advance
async function toGate2(ctx, calls) {
  const deps = { db: ctx.db, exec: fakeExec(calls), runsDir: ctx.runsDir, log() {} };
  await advance(ctx.row, deps);
  const pains = ctx.db.rows.get("r1").data.pains.map(p => p.id).slice(0, 2);
  await ctx.db.update("r1", { status: "answered", answer: { ids: pains } });
  await advance(ctx.db.rows.get("r1"), deps);
  return deps;
}

test("claudeArgs: each tool is its own argument, with the flags claude expects", () => {
  const a = claudeArgs("hello", "sonnet");
  assert.equal(a[0], "-p"); assert.equal(a[1], "hello");
  assert.equal(a[a.indexOf("--model") + 1], "sonnet");
  assert.equal(a[a.indexOf("--permission-mode") + 1], "acceptEdits");
  assert.equal(a[a.indexOf("--add-dir") + 1], SKILL_DIR);
  const tools = a.slice(a.indexOf("--allowedTools") + 1);
  assert.ok(tools.includes("WebSearch") && tools.includes("Bash(uv run:*)"));
  assert.ok(tools.every(t => !t.includes(" ") || t.startsWith("Bash(")));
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
  await db.update("r1", { status: "answered", answer: { ids: ideas } });
  await advance(db.rows.get("r1"), deps);
  const r = db.rows.get("r1");
  assert.equal(r.status, "done"); assert.strictEqual(r.data.partial, false);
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

test("an empty answer fails the run with a clear message instead of crashing", async () => {
  const { runsDir, row, db } = setup(); const calls = [];
  const deps = { db, exec: fakeExec(calls), runsDir, log() {} };
  await advance(row, deps);
  await db.update("r1", { status: "answered", answer: { ids: [] } });
  await advance(db.rows.get("r1"), deps);
  const r = db.rows.get("r1");
  assert.equal(r.status, "failed");
  assert.match(r.error, /no pains were selected at Gate 1/);
  assert.equal(calls.filter(p => p.includes("stages/ideate.md")).length, 0);
});

test("an unknown id fails the run with the helper's message", async () => {
  const { runsDir, row, db } = setup();
  const deps = { db, exec: fakeExec([]), runsDir, log() {} };
  await advance(row, deps);
  await db.update("r1", { status: "answered", answer: { ids: ["P99"] } });
  await advance(db.rows.get("r1"), deps);
  assert.equal(db.rows.get("r1").status, "failed");
  assert.match(db.rows.get("r1").error, /unknown ids: P99/);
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
