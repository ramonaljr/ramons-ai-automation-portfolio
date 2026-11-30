import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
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

// Environment for every child: PATH/HOME/USER/LANG/TMPDIR plus what claude itself needs to
// authenticate (its own credentials, never Supabase or other project secrets).
const ENV_KEEP = ["PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TMPDIR", "SHELL",
  "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR"];
export function cleanEnv(src = process.env) {
  const out = {};
  for (const k of ENV_KEEP) if (src[k] !== undefined) out[k] = src[k];
  return out;
}

const CAP = 1024 * 1024;
const tail = (s) => (s.length > CAP ? s.slice(s.length - CAP) : s);

// Runs a child in its own process group. On abort or timeout the whole group gets SIGTERM, then
// SIGKILL after killGraceMs. Resolves only when the child has closed. Timeout gives code 124.
export function realExec(cmd, args, { cwd, signal, timeoutMs = STAGE_TIMEOUT, killGraceMs = 5000, env = cleanEnv() } = {}) {
  return new Promise((res) => {
    let out = "", err = "", timedOut = false, killTimer = null, settled = false;
    const p = spawn(cmd, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const finish = (code) => {
      if (settled) return; settled = true;
      clearTimeout(t); clearTimeout(killTimer); signal?.removeEventListener("abort", kill);
      if (timedOut) { code = 124; err = tail(err + `\ntimed out after ${+(timeoutMs / 60000).toFixed(2)}m`); }
      res({ code: code ?? 1, stdout: out, stderr: err });
    };
    const group = (sig) => { try { process.kill(-p.pid, sig); } catch { try { p.kill(sig); } catch { /* gone */ } } };
    function kill() {
      group("SIGTERM");
      killTimer ??= setTimeout(() => group("SIGKILL"), killGraceMs);
    }
    const t = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    p.stdout.setEncoding("utf8"); p.stderr.setEncoding("utf8");
    p.stdout.on("data", d => { out = tail(out + d); });
    p.stderr.on("data", d => { err = tail(err + d); });
    p.on("error", e => { if (!p.pid) { err = tail(err + String(e)); finish(1); } });
    p.on("close", code => finish(code));
    if (signal?.aborted) kill(); else signal?.addEventListener("abort", kill);
  });
}

// Headless claude, locked down because stage agents read untrusted web pages and must be
// treated as prompt-injectable:
//  - --tools limits the built-in set: no Bash (the worker runs every command), no Glob/Grep.
//  - Read/Edit are path-scoped to the run folder (Read also <skill>/stages/**). Absolute path
//    rules use a "//" prefix. Edit rules cover Write too (claude warns that Write(...) rules
//    are not matched). Anything else is not allowed and, with no human in -p mode, is denied.
//  - --disallowedTools is defense in depth for secrets and the skill's own files.
//  - --setting-sources "" ignores user/project/local settings, so a global permissions.allow
//    cannot widen the agent. --strict-mcp-config with an empty config means no MCP servers
//    (no Composio or other connectors to exfiltrate through).
//  - The caller spawns it with cleanEnv() so no Supabase or other secrets are in its environment.
// WebSearch and WebFetch are needed for research; they are the remaining exfiltration surface.
// Subagents (opts.agents): "Agent" is added to --tools and --allowedTools and the definitions go in
// --agents. The spike (spike/README.md) proved the lockdown above binds subagents too: they cannot
// read .env* or run Bash even when their own definition asks for it. agentDefs() still strips Bash
// and Agent from every definition so subagents can never get Bash or nest agents.
// opts.sessionId presets the session (--session-id), opts.resume continues one (--resume); both
// must be UUIDs and are mutually exclusive. Output is always JSON (see parseClaudeJson).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function claudeArgs(prompt, model, runDir, { agents, sessionId, resume } = {}) {
  if (sessionId !== undefined && resume !== undefined) throw new Error("claudeArgs: pass sessionId or resume, not both");
  for (const [k, v] of [["sessionId", sessionId], ["resume", resume]])
    if (v !== undefined && !UUID_RE.test(String(v))) throw new Error(`claudeArgs: ${k} must be a UUID`);
  const abs = (p) => "/" + resolve(p);   // "//Users/..." = absolute path in permission rules
  const run = abs(runDir), skill = abs(SKILL_DIR), repo = abs(REPO);
  const withAgents = agents && typeof agents === "object";
  const args = ["-p", prompt, "--model", model, "--permission-mode", "acceptEdits",
    "--tools", "Read", "Write", "Edit", "WebSearch", "WebFetch", ...(withAgents ? ["Agent"] : []),
    "--allowedTools", `Read(${run}/**)`, `Read(${skill}/stages/**)`, `Edit(${run}/**)`, "WebSearch", "WebFetch", ...(withAgents ? ["Agent"] : []),
    "--disallowedTools", `Read(${repo}/**/.env*)`, `Read(${repo}/.env*)`, "Read(~/.ssh/**)", "WebFetch(domain:localhost)", "WebFetch(domain:127.0.0.1)", "WebFetch(domain:0.0.0.0)", "WebFetch(domain:169.254.169.254)", `Edit(${skill}/**)`, `Edit(${repo}/**/.env*)`,
    "--setting-sources", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--output-format", "json"];
  if (withAgents) args.push("--agents", JSON.stringify(agents));
  if (sessionId !== undefined) args.push("--session-id", sessionId);
  if (resume !== undefined) args.push("--resume", resume);
  return args;
}

const MODEL_RE = /^[a-z0-9.\-]+$/;
export function models(env = process.env) {
  const pick = (v, d) => (typeof v === "string" && MODEL_RE.test(v) ? v : d);
  return {
    orch: pick(env.IDEA_ORCHESTRATOR_MODEL, "opus"),
    work: pick(env.IDEA_WORKER_MODEL, pick(env.IDEA_MODEL, "sonnet")),
    light: pick(env.IDEA_LIGHT_MODEL, "haiku"),
    orchFallback: pick(env.IDEA_ORCHESTRATOR_FALLBACK, "sonnet"),
  };
}

const AGENT_TOOLS = ["Read", "Write", "Edit", "WebSearch", "WebFetch"];
// Substitutes "${IDEA_WORKER_MODEL}" / "${IDEA_LIGHT_MODEL}" and restricts each agent's tools to
// AGENT_TOOLS (so never Bash, never Agent).
export function agentDefs(defs, m = models()) {
  const out = {};
  for (const [name, d] of Object.entries(defs || {})) {
    const model = d.model === "${IDEA_WORKER_MODEL}" ? m.work : d.model === "${IDEA_LIGHT_MODEL}" ? m.light : d.model;
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(name)) throw new Error(`agentDefs: bad agent name ${name}`);
    const tools = (Array.isArray(d.tools) ? d.tools : []).filter(t => AGENT_TOOLS.includes(t));
    // an empty or missing list may mean "inherit all tools" to the CLI, so never allow it
    if (!tools.length) throw new Error(`agentDefs: agent ${name} has no allowed tools`);
    out[name] = { ...d, model, tools };
  }
  return out;
}

const LIMIT_RE = /hit your (session|usage|weekly) limit|usage limit reached|rate limit/i;
// Reset time parsing is deliberately modest: "resets 3pm", "resets at 3:30 pm", "resets at 15:00".
// Returns the next occurrence of that clock time (local time) after `now`, as an ISO string.
function parseReset(text, now = new Date()) {
  const m = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(text);
  if (!m) return null;
  let h = +m[1]; const min = m[2] ? +m[2] : 0; const ap = m[3]?.toLowerCase();
  if (min > 59) return null;
  if (ap) { if (h < 1 || h > 12) return null; h = (h % 12) + (ap === "pm" ? 12 : 0); }
  else if (h > 23) return null;
  const d = new Date(now); d.setHours(h, min, 0, 0);
  if (d <= now) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

// Parses `claude --output-format json` stdout.
export function parseClaudeJson(stdout, now = new Date()) {
  const raw = String(stdout ?? "");
  let j;
  try { j = JSON.parse(raw); } catch { j = null; }
  if (!j || typeof j !== "object" || Array.isArray(j))
    return { isError: true, result: raw.slice(-300), limited: LIMIT_RE.test(raw) };
  const result = typeof j.result === "string" ? j.result : "";
  // Only a failed call can be a usage limit; a successful result may merely mention "rate limit".
  const failed = j.is_error === true || (typeof j.subtype === "string" && j.subtype.startsWith("error"));
  const limited = failed && (LIMIT_RE.test(result) || LIMIT_RE.test(raw));
  return { sessionId: j.session_id ?? null, isError: !!j.is_error, result, limited, resetAt: limited ? parseReset(result || raw, now) : null };
}

// Session ids per stage, kept in <runDir>/.sessions.json. Missing or corrupt file = empty.
export function sessionStore(runDir) {
  const file = join(runDir, ".sessions.json");
  const load = () => {
    try { const o = JSON.parse(readFileSync(file, "utf8")); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; }
  };
  return {
    get: (stage) => load()[stage],
    set(stage, id) {
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ ...load(), [stage]: id }));
      renameSync(tmp, file);
    },
  };
}

export function writeModels(runDir, m) {
  writeFileSync(join(runDir, "models.yaml"), `orchestrator: ${m.orch}\nworker: ${m.work}\nlight: ${m.light}\n`);
}

function stagePrompt(dir, stage, { angle, errors } = {}) {
  let p = `Run folder: ${dir}\nRead "${SKILL_DIR}/stages/${stage}.md" and follow it exactly. Write your output file in the run folder.`;
  if (angle) p += `\nANGLE: ${angle}`;
  if (errors) p += `\nYour previous ${stage} output failed validation. The validator reported:\n${errors}\nFix the file in place.`;
  return p;
}

const now = () => new Date().toISOString();
const clean = (s, n) => String(s).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n);
const errLines = (r) => (r.stdout + "\n" + r.stderr).split("\n").filter(l => l.startsWith("ERROR"));
const errText = (r) => errLines(r).join("\n") || (r.stderr || r.stdout).slice(-500);
const GATE_FILE = { gate1: "02-diagnose.md", gate2: "04-judge.md" };
const GATE_WHAT = { gate1: "pains", gate2: "ideas" };
const RUN_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/;

// Stop: the run was cancelled (or its row deleted). Shutdown: the worker is exiting.
class Stop extends Error {}
class Shutdown extends Error {}
class SiblingAbort extends Error {}

export async function advance(row, { db, exec = realExec, runsDir = join(REPO, "runs"), model = process.env.IDEA_MODEL || "sonnet", log = console.log, cancelPollMs = 5000, signal: shutdown } = {}) {
  let logLines = Array.isArray(row.log) ? row.log : [];
  let cur = row.stage || "run";
  // Writes are conditional so a cancel from the dashboard can never be overwritten:
  // "running" = progress writes (only while running); "final" = gate/done/failed (anything but cancelled).
  const FILTER = { running: "eq.running", final: "neq.cancelled" };
  const write = async (fields, mode = "running") => {
    if (!(await db.updateIf(row.id, FILTER[mode], fields))) throw new Stop();
  };
  const note = async (stage, msg, extra = {}, mode = "running") => {
    cur = stage; logLines = [...logLines, { at: now(), stage, msg: clean(msg, 500) }]; log(`[${row.run}] ${stage}: ${clean(msg, 500)}`);
    await write({ stage, log: logLines, ...extra }, mode);
  };

  if (!RUN_RE.test(String(row.run))) {
    await note(cur, "invalid run name", { status: "failed", error: "invalid run name" }, "final").catch(() => {});
    return;
  }
  const dir = join(runsDir, row.run); mkdirSync(dir, { recursive: true });

  const cancelled = async () => { try { const r = await db.get(row.id); return r == null || r.status === "cancelled"; } catch { return false; } };

  // Every child gets the run folder as cwd. While it runs: poll for cancel (kill the child),
  // and kill it on worker shutdown or when `extra` (sibling failure) aborts.
  const run = async (cmd, args, extra) => {
    if (shutdown?.aborted) throw new Shutdown();
    if (await cancelled()) throw new Stop();
    const ac = new AbortController(); let why = null;
    const abort = (w) => () => { why ??= w; ac.abort(); };
    const onShutdown = abort("shutdown"), onExtra = abort("sibling");
    shutdown?.addEventListener("abort", onShutdown); extra?.addEventListener("abort", onExtra);
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try { if (await cancelled()) abort("cancel")(); } finally { inFlight = false; }
    }, cancelPollMs);
    try {
      const r = await exec(cmd, args, { cwd: dir, signal: ac.signal });
      if (why === "cancel") throw new Stop();
      if (why === "shutdown") throw new Shutdown();
      if (why === "sibling") throw new SiblingAbort("aborted because another angle failed");
      return r;
    } finally { clearInterval(timer); shutdown?.removeEventListener("abort", onShutdown); extra?.removeEventListener("abort", onExtra); }
  };
  const py = async (script, ...a) => { const [c, args] = PY(script, ...a); const r = await run(c, args); if (r.code !== 0) throw new Error(`${script}: ${errText(r)}`); return r.stdout.trim(); };
  const partial = async () => { await py("build_run_json.py", dir, "--partial"); return JSON.parse(readFileSync(join(dir, "run.json"), "utf8")); };
  const claude = async (stage, opts, extra) => { const r = await run("claude", claudeArgs(stagePrompt(dir, stage, opts), model, dir), extra); if (r.code !== 0) throw new Error(`${stage}: claude exited ${r.code}: ${(r.stderr || r.stdout).slice(-300)}`); };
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
  // Research angles run in parallel; the first failure aborts the siblings.
  const checkAngles = async () => {
    const grp = new AbortController();
    const results = await Promise.allSettled(ANGLES.map(angle =>
      claude("check", { angle }, grp.signal).catch((e) => { grp.abort(); throw e; })));
    const bad = results.filter(r => r.status === "rejected").map(r => r.reason);
    if (!bad.length) return;
    throw bad.find(e => e instanceof Stop || e instanceof Shutdown) || bad.find(e => !(e instanceof SiblingAbort)) || bad[0];
  };

  try {
    // Resume safety: next_stage only checks that files exist, so a crash between claude writing a
    // file and its validation would skip validation. Re-validate the latest stage file. Only a
    // clean "this file is invalid" verdict moves it aside (kept as .invalid-<ts>) so the stage
    // re-runs; any other validator failure (crash, missing uv, a bad sibling file) fails the run
    // and leaves every file alone.
    for (const stage of LATEST_FIRST) {
      const file = join(dir, STAGE_FILE[stage]);
      if (!existsSync(file)) continue;
      const [c, a] = PY("validate_stage.py", file);
      const v = await run(c, a);
      if (v.code !== 0) {
        const errs = errLines(v);
        if (v.code !== 1 || errs.length === 0 || errs.some(l => l.includes("not your file") || l.includes("Errno")))
          throw new Error(`validate_stage could not judge ${STAGE_FILE[stage]}: ${errText(v)}`);
        renameSync(file, `${file}.invalid-${Date.now()}`);
        await note(stage, `existing ${STAGE_FILE[stage]} failed validation on resume (kept as .invalid), re-running: ${errs[0]}`);
      }
      break;
    }

    if (row.status === "answered") {
      const ns = await py("next_stage.py", dir);
      if (ns !== "gate1" && ns !== "gate2") {
        // Either the answer was already applied before a crash (the stage file has `selected` and
        // we are past the gate) or the stage behind the gate is re-running and the answer is stale.
        const applied = ["ideate", "judge", "gate2", "refine", "report"].includes(ns);
        await note(ns, applied ? "answer already applied" : "answer discarded, earlier stage is re-running", { status: "running", gate: null, answer: null });
      } else {
        const ids = (row.answer?.ids || []).filter(x => typeof x === "string" && x.trim());
        let bad = ids.length === 0 ? `no ${GATE_WHAT[ns]} were selected` : null;
        if (!bad) {
          // only a clean verdict (exit 1 with an ERROR line) is a bad answer; anything else fails the run
          const [c, a] = PY("select_ids.py", join(dir, GATE_FILE[ns]), ids.join(","));
          const r = await run(c, a);
          if (r.code !== 0) {
            if (r.code === 1 && errLines(r).length > 0) bad = errLines(r).join("; ");
            else throw new Error(`select_ids.py: ${errText(r)}`);
          }
        }
        if (bad) {
          // a bad answer is not a failed run: put the gate back and let Ramon answer again
          await note(ns, `answer rejected (${bad}); pick again`,
            { status: ns === "gate1" ? "waiting_gate1" : "waiting_gate2", gate: gateFor(ns), answer: null }, "final");
          return;
        }
        await note(ns, `selected ${ids.join(", ")}`, { status: "running", gate: null, answer: null });
      }
    }
    for (;;) {
      if (shutdown?.aborted) throw new Shutdown();
      if (await cancelled()) throw new Stop();
      const ns = await py("next_stage.py", dir);
      if (ns === "intake") {
        const i = row.input || {};
        await py("intake.py", dir, String(i.text || ""), String(i.idea_type || "automation"), String(i.region || ""), String(i.constraints || ""), i.mode === "idea" ? "idea" : "industry");
      } else if (ns === "check") {
        await note("check", "researching market, players and complaints");
        await checkAngles();
        await py("merge_check.py", dir);
      } else if (ns === "gate1" || ns === "gate2") {
        const data = await partial();
        await write({ status: ns === "gate1" ? "waiting_gate1" : "waiting_gate2", gate: gateFor(ns), stage: ns, data }, "final");
        await note(ns, "waiting for your picks", {}, "final");
        return;
      } else if (ns === "report") {
        await py("build_run_json.py", dir);
        const data = JSON.parse(readFileSync(join(dir, "run.json"), "utf8"));
        await write({ data: { ...data, partial: false } });
        await note("report", "done", { status: "done" }, "final");
        return;
      } else {
        await note(ns, "running");
        await validated(ns);
        if (ns === "judge") await py("score.py", dir);
      }
      await write({ data: await partial() });
      await note(ns, "finished");
    }
  } catch (e) {
    if (e instanceof Stop) { log(`[${row.run}] ${cur}: cancelled`); return; }
    if (e instanceof Shutdown) {
      logLines = [...logLines, { at: now(), stage: cur, msg: "worker stopped, run re-queued" }];
      await db.updateIf(row.id, "eq.running", { status: "queued", log: logLines }).catch(() => {});
      return;
    }
    const msg = clean(e.message, 1000);
    logLines = [...logLines, { at: now(), stage: cur, msg: clean(`failed: ${msg}`, 500) }];
    log(`[${row.run}] ${cur}: failed: ${msg}`);
    await db.updateIf(row.id, FILTER.final, { stage: cur, log: logLines, status: "failed", error: msg });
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
const failures = new Map();   // row id -> consecutive poll failures
export const MAX_POLL_FAILURES = 3;
export async function tick({ db, deps, advanceFn = advance, log = console.log }) {
  let claimed = null;
  try {
    const row = await db.nextJob();
    if (!row) return false;
    claimed = await db.claim(row.id, row.status);
    if (!claimed) return false;
    // advance needs the pre-claim status ("answered" rows carry a gate answer); a row that was
    // re-queued after a restart but still holds an answer is treated as answered too.
    const status = row.status === "queued" && claimed.answer?.ids ? "answered" : row.status;
    await advanceFn({ ...claimed, status }, deps);
    failures.delete(claimed.id);
    return true;
  } catch (e) {
    log(`poll error: ${e.message}`);
    // best effort: don't leave a claimed row stuck in "running" (startup also re-queues it)
    if (claimed) {
      const n = (failures.get(claimed.id) || 0) + 1;
      failures.set(claimed.id, n);
      try {
        if (n >= MAX_POLL_FAILURES) {
          failures.delete(claimed.id);
          const msg = String(e.message).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 1000);
          await db.updateIf(claimed.id, "neq.cancelled", { status: "failed", error: `gave up after ${n} attempts: ${msg}` });
        } else await db.updateIf(claimed.id, "eq.running", { status: "queued" });
      } catch { /* db unreachable */ }
    }
    return false;
  }
}

// The worker loop. The heartbeat runs on its own timer so a long stage never looks like "offline".
// Aborting `signal` stops the current child, re-queues the run, then returns.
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
      const did = await tick({ db, deps: { ...deps, log, signal }, advanceFn, log });
      if (!did) await sleep(pollMs, signal);
    }
  } finally { clearInterval(timer); }
}
