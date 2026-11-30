import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SKILL_DIR = join(REPO, "idea-gen");
const PY = (script, ...args) => ["uv", ["run", "--with", "pyyaml", "python", join(SKILL_DIR, "scripts", script), ...args]];
const STAGE_FILE = { diagnose: "02-diagnose.md", ideate: "03-ideas.md", judge: "04-judge.md", refine: "05-briefs.md" };
// stages whose output file is validated, latest first (used to re-validate on resume)
const LATEST_FIRST = ["refine", "judge", "ideate", "diagnose"];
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

// claude -p <prompt> ...: each allowed tool is its own argv entry (--allowedTools is variadic).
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
const GATE_FILE = { gate1: "02-diagnose.md", gate2: "04-judge.md" };
const GATE_WHAT = { gate1: "pains", gate2: "ideas" };

class Stop extends Error {}

export async function advance(row, { db, exec = realExec, runsDir = join(REPO, "runs"), model = process.env.IDEA_MODEL || "sonnet", log = console.log, cancelPollMs = 5000 }) {
  const dir = join(runsDir, row.run); mkdirSync(dir, { recursive: true });
  let logLines = Array.isArray(row.log) ? row.log : [];
  let cur = row.stage || "run";
  const note = async (stage, msg, extra = {}) => { cur = stage; logLines = [...logLines, { at: now(), stage, msg }]; log(`[${row.run}] ${stage}: ${msg}`); await db.update(row.id, { stage, log: logLines, ...extra }); };
  const cancelled = async () => (await db.get(row.id))?.status === "cancelled";
  // Every child gets the run folder as cwd. While it runs, poll for cancel and kill it.
  const run = async (cmd, args) => {
    if (await cancelled()) throw new Stop();
    const ac = new AbortController();
    const timer = setInterval(async () => { try { if (await cancelled()) ac.abort(); } catch { /* keep polling */ } }, cancelPollMs);
    try {
      const r = await exec(cmd, args, { cwd: dir, signal: ac.signal });
      if (ac.signal.aborted) throw new Stop();
      return r;
    } finally { clearInterval(timer); }
  };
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
      if (v.code !== 0 || !existsSync(file)) throw new Error(`${stage}: ${errText(v) || "output file missing"}`);
    }
  };

  try {
    // Resume safety: next_stage only checks that files exist, so a crash between claude writing
    // a file and its validation would skip validation. Re-validate the latest stage file and
    // delete it if invalid, so that stage runs again (judge re-scores after it).
    for (const stage of LATEST_FIRST) {
      const file = join(dir, STAGE_FILE[stage]);
      if (!existsSync(file)) continue;
      const [c, a] = PY("validate_stage.py", file);
      const v = await run(c, a);
      if (v.code !== 0) {
        unlinkSync(file);
        await note(stage, `existing ${STAGE_FILE[stage]} failed validation on resume, re-running (${errText(v).split("\n")[0]})`);
      }
      break;
    }

    if (row.status === "answered") {
      const ns = await py("next_stage.py", dir);
      if (ns !== "gate1" && ns !== "gate2") {
        // the stage behind the gate was re-run; the old answer no longer applies
        await note(ns, "answer discarded, earlier stage is re-running", { status: "running", gate: null, answer: null });
      } else {
        const ids = (row.answer?.ids || []).filter(x => typeof x === "string" && x.trim());
        if (ids.length === 0) throw new Error(`no ${GATE_WHAT[ns]} were selected at ${ns === "gate1" ? "Gate 1" : "Gate 2"}; pick at least one and retry`);
        await py("select_ids.py", join(dir, GATE_FILE[ns]), ids.join(","));
        await note(ns, `selected ${ids.join(", ")}`, { status: "running", gate: null, answer: null });
      }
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
    if (e instanceof Stop) { await note(cur, "cancelled", { status: "cancelled" }); return; }
    await note(cur, `failed: ${e.message}`, { status: "failed", error: String(e.message).slice(0, 1000) });
  }
}

export const gateFor = (ns) => ({ kind: ns === "gate1" ? "pains" : "ideas" });

const sleep = (ms, signal) => new Promise((res) => {
  if (signal?.aborted) return res();
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); signal?.removeEventListener("abort", done); res(); }
  signal?.addEventListener("abort", done);
});

// One poll: claim the oldest job and advance it. Returns true if a job was handled.
export async function tick({ db, deps, advanceFn = advance, log = console.log }) {
  try {
    const row = await db.nextJob();
    if (!row) return false;
    const claimed = await db.claim(row.id, row.status);
    if (!claimed) return false;
    // advance needs the pre-claim status ("answered" rows carry a gate answer); a row that was
    // re-queued after a restart but still holds an answer is treated as answered too.
    const status = row.status === "queued" && claimed.answer?.ids ? "answered" : row.status;
    await advanceFn({ ...claimed, status }, deps);
    return true;
  } catch (e) {
    log(`poll error: ${e.message}`);
    return false;
  }
}

// The worker loop. The heartbeat runs on its own timer so a long stage never looks like "offline".
// Aborting `signal` lets the current step finish, then returns.
export async function runWorker({ db, deps, log = console.log, pollMs = 5000, heartbeatMs = 5000, signal, advanceFn = advance }) {
  try {
    const n = await db.requeueRunning();
    if (n) log(`re-queued ${n} interrupted run(s)`);
  } catch (e) { log(`requeue failed: ${e.message}`); }
  const beat = async () => { try { await db.heartbeat(); } catch (e) { log(`heartbeat failed: ${e.message}`); } };
  await beat();
  const timer = setInterval(beat, heartbeatMs);
  try {
    while (!signal?.aborted) {
      const did = await tick({ db, deps: { ...deps, log }, advanceFn, log });
      if (!did) await sleep(pollMs, signal);
    }
  } finally { clearInterval(timer); }
}
