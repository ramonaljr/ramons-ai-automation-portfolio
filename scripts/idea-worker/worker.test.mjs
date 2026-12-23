import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HEARTBEAT_MS, IDLE_POLL_MS, runWorker, tick } from "./lib.mjs";

function fakeDb(jobs) {
  const q = [...jobs]; const s = { beats: 0, claims: [], requeued: 0 };
  return { s,
    requeueRunning: async () => { s.requeued++; return 0; },
    heartbeat: async () => { s.beats++; },
    nextJob: async () => q[0] ?? null,
    claim: async (id, from) => { s.claims.push([id, from]); const r = q.shift(); return r ? { ...r, status: "running" } : null; },
  };
}
// Its own folder, so these tests never meet the lock of a real worker running from this repo.
const runsDir = mkdtempSync(join(tmpdir(), "idea-worker-"));
test.after(() => rmSync(runsDir, { recursive: true, force: true }));
const quiet = () => {};

test("a paused worker leaves queued work alone until resumed", async () => {
  const db = fakeDb([{ id: "a", status: "queued" }]);
  let paused = true;
  db.isPaused = async () => paused;
  const opts = { db, deps: {}, advanceFn: async () => {}, log: quiet };
  assert.equal(await tick(opts), false);
  assert.deepEqual(db.s.claims, []);
  paused = false;
  assert.equal(await tick(opts), true);
  assert.deepEqual(db.s.claims, [["a", "queued"]]);
});

test("tick passes the pre-claim status to advance", async () => {
  const db = fakeDb([{ id: "a", status: "answered", answer: { ids: ["P1"] } }]);
  let seen;
  assert.equal(await tick({ db, deps: {}, advanceFn: async (row) => { seen = row; }, log: quiet }), true);
  assert.equal(seen.status, "answered"); assert.deepEqual(db.s.claims, [["a", "answered"]]);
});

test("a re-queued row that still holds an answer is advanced as answered", async () => {
  const db = fakeDb([{ id: "a", status: "queued", answer: { ids: ["P1"] } }]);
  let seen; await tick({ db, deps: {}, advanceFn: async (row) => { seen = row; }, log: quiet });
  assert.equal(seen.status, "answered");
});

test("tick returns false when the claim is lost or no job, and survives errors", async () => {
  assert.equal(await tick({ db: fakeDb([]), deps: {}, log: quiet }), false);
  const lost = { nextJob: async () => ({ id: "a", status: "queued" }), claim: async () => null };
  assert.equal(await tick({ db: lost, deps: {}, log: quiet }), false);
  const logs = [];
  const boom = { nextJob: async () => { throw new Error("network down"); } };
  assert.equal(await tick({ db: boom, deps: {}, log: (m) => logs.push(m) }), false);
  assert.match(logs[0], /network down/);
});

test("runWorker re-queues on start, heartbeats during a long job, and stops on abort", async () => {
  const db = fakeDb([{ id: "a", status: "queued" }]);
  const ac = new AbortController(); let beatsDuringJob = 0;
  const advanceFn = async () => { const b = db.s.beats; await new Promise(r => setTimeout(r, 80)); beatsDuringJob = db.s.beats - b; ac.abort(); };
  await runWorker({ db, deps: { runsDir }, log: quiet, pollMs: 10, heartbeatMs: 10, signal: ac.signal, advanceFn });
  assert.equal(db.s.requeued, 1);
  assert.ok(beatsDuringJob >= 3, `heartbeats during job: ${beatsDuringJob}`);
});

test("idle timing stays light on Supabase without the worker looking offline", () => {
  const OFFLINE_AFTER_MS = 90_000; // src/app/api/ideas/worker/route.ts
  assert.ok(IDLE_POLL_MS >= 30_000, `idle poll: ${IDLE_POLL_MS}`);
  assert.ok(HEARTBEAT_MS >= 30_000, `heartbeat: ${HEARTBEAT_MS}`);
  assert.ok(HEARTBEAT_MS * 3 <= OFFLINE_AFTER_MS, "two missed heartbeats must not read as offline");
});

test("runWorker keeps polling after a poll error", async () => {
  let n = 0; const ac = new AbortController();
  const db = { requeueRunning: async () => 0, heartbeat: async () => { throw new Error("hb"); },
    nextJob: async () => { if (++n >= 3) ac.abort(); throw new Error("poll"); } };
  await runWorker({ db, deps: { runsDir }, log: quiet, pollMs: 5, heartbeatMs: 1000, signal: ac.signal });
  assert.ok(n >= 3);
});

test("a poll that throws after claiming puts the row back in the queue", async () => {
  const updates = [];
  const db = { nextJob: async () => ({ id: "a", status: "queued" }), claim: async () => ({ id: "a", status: "running" }),
    updateIf: async (...a) => { updates.push(a); return {}; } };
  assert.equal(await tick({ db, deps: {}, advanceFn: async () => { throw new Error("db down"); }, log: quiet }), false);
  assert.deepEqual(updates, [["a", "eq.running", { status: "queued" }]]);
});

test("the requeue is best effort: a dead database does not throw", async () => {
  const db = { nextJob: async () => ({ id: "a", status: "queued" }), claim: async () => ({ id: "a" }),
    updateIf: async () => { throw new Error("still down"); } };
  assert.equal(await tick({ db, deps: {}, advanceFn: async () => { throw new Error("x"); }, log: quiet }), false);
});

test("runWorker hands the shutdown signal to advance", async () => {
  const db = fakeDb([{ id: "a", status: "queued" }]); const ac = new AbortController(); let got;
  await runWorker({ db, deps: { runsDir }, log: quiet, pollMs: 5, heartbeatMs: 1000, signal: ac.signal, advanceFn: async (_r, d) => { got = d.signal; ac.abort(); } });
  assert.equal(got, ac.signal);
});

test("a row that keeps failing is failed after 3 attempts instead of re-queued forever", async () => {
  const updates = [];
  const db = { nextJob: async () => ({ id: "loop1", status: "queued" }), claim: async () => ({ id: "loop1", status: "running" }),
    updateIf: async (...a) => { updates.push(a); return {}; } };
  const advanceFn = async () => { throw new Error("always broken"); };
  for (let i = 0; i < 3; i++) await tick({ db, deps: {}, advanceFn, log: quiet });
  assert.deepEqual(updates[0], ["loop1", "eq.running", { status: "queued" }]);
  assert.deepEqual(updates[1], ["loop1", "eq.running", { status: "queued" }]);
  assert.equal(updates[2][1], "neq.cancelled");
  assert.equal(updates[2][2].status, "failed");
  assert.match(updates[2][2].error, /always broken/);
});
