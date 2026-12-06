import test from "node:test";
import assert from "node:assert/strict";
import { makeDb } from "./supabase.mjs";

const URL_ = "https://example.supabase.co";
const KEY = "fake-service-key-123";
const OWNER = "00000000-0000-0000-0000-000000000001";

function fakeFetch(responses) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", headers: init.headers || {}, body: init.body });
    calls[calls.length - 1].signal = init.signal;
    const r = responses.shift() ?? { status: 200, body: [] };
    if (r.throw) throw new Error(r.throw);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => JSON.stringify(r.body), json: async () => r.body };
  };
  return { f, calls };
}
const mk = (responses) => { const ff = fakeFetch(responses); return { ...ff, db: makeDb({ url: URL_ + "/", key: KEY, owner: OWNER, fetch: ff.f, backoffMs: 1 }) }; };

test("claim asks the database to check the pause switch and claim in one call", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "a", status: "running" }] }, { status: 200, body: [] }]);
  assert.deepEqual(await db.claim("a", "queued"), { id: "a", status: "running" });
  const c = calls[0];
  assert.equal(c.method, "POST");
  assert.equal(c.url, `${URL_}/rest/v1/rpc/claim_idea_run`);
  assert.deepEqual(JSON.parse(c.body), { p_owner: OWNER, p_id: "a", p_status: "queued" });
  assert.equal(await db.claim("a", "queued"), null);
});

test("pause check requires a worker row with an open queue", async () => {
  const { db, calls } = mk([[], [{ paused: true }], [{ paused: false }]].map(body => ({ status: 200, body })));
  assert.equal(await db.isPaused(), true);
  assert.equal(await db.isPaused(), true);
  assert.equal(await db.isPaused(), false);
  assert.equal(calls[0].url, `${URL_}/rest/v1/idea_worker?owner=eq.${OWNER}&select=paused&limit=1`);
});

test("nextJob reads the oldest due queued or answered row for the owner", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "x" }] }]);
  assert.deepEqual(await db.nextJob(), { id: "x" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "GET");
  const m = calls[0].url.match(/^(.*)or=\(retry_after\.is\.null,retry_after\.lte\.([^)]+)\)(.*)$/);
  assert.ok(m, "retry_after filter present");
  assert.ok(Math.abs(Date.parse(decodeURIComponent(m[2])) - Date.now()) < 5000);
  assert.equal(m[1] + m[3], `${URL_}/rest/v1/idea_runs?status=in.(queued,answered)&owner=eq.${OWNER}&&order=created_at.asc&limit=1&select=*`);
});

test("nextJob falls back to a waiting_reply row with a pending answer and attaches _reply (one message query)", async () => {
  const old = { id: "m1", run_id: "w2", kind: "question", answered_at: "2026-01-01T00:00:00Z" };
  const reply = { id: "m2", run_id: "w2", kind: "question", answered_at: "2026-01-02T00:00:00Z" };
  const other = { id: "m3", run_id: "zzz", kind: "question", answered_at: "2026-01-03T00:00:00Z" };
  const { db, calls } = mk([
    { status: 200, body: [] },
    { status: 200, body: [{ id: "w1" }, { id: "w2" }] },
    { status: 200, body: [other, reply, old] },   // newest first, as the query orders them
  ]);
  const job = await db.nextJob();
  assert.equal(job.id, "w2");
  assert.deepEqual(job._reply, reply);
  assert.equal(calls.length, 3, "no per-run lookups");
  assert.equal(calls[1].url, `${URL_}/rest/v1/idea_runs?status=eq.waiting_reply&owner=eq.${OWNER}&order=created_at.asc&limit=20&select=*`);
  assert.equal(calls[2].url, `${URL_}/rest/v1/idea_messages?owner=eq.${OWNER}&kind=eq.question&answered_at=not.is.null&meta->>consumed=is.null&run_id=in.(w1,w2)&order=at.desc&select=*`);
});

test("nextJob returns null when nothing is queued and no waiting row has an answer", async () => {
  const { db, calls } = mk([{ status: 200, body: [] }, { status: 200, body: [{ id: "w1" }] }, { status: 200, body: [] }]);
  assert.equal(await db.nextJob(), null);
  assert.equal(calls.length, 3);
});

test("nextJob makes no message query when nobody is waiting", async () => {
  const { db, calls } = mk([{ status: 200, body: [] }, { status: 200, body: [] }]);
  assert.equal(await db.nextJob(), null);
  assert.equal(calls.length, 2);
});

test("postMessage inserts a row with owner and returns it; body is truncated to 4000", async () => {
  const { db, calls } = mk([{ status: 201, body: [{ id: "m1" }] }]);
  const row = await db.postMessage("r&1", { role: "ai", kind: "question", body: "x".repeat(5000), options: ["a", "b"] });
  assert.deepEqual(row, { id: "m1" });
  const c = calls[0];
  assert.equal(c.method, "POST");
  assert.equal(c.url, `${URL_}/rest/v1/idea_messages`);
  assert.equal(c.headers.Prefer, "return=representation");
  const b = JSON.parse(c.body);
  assert.equal(b.owner, OWNER); assert.equal(b.run_id, "r&1");
  assert.equal(b.role, "ai"); assert.equal(b.kind, "question");
  assert.equal(b.body.length, 4000);
  assert.deepEqual(b.options, ["a", "b"]);
  assert.equal(b.meta, null);
});

test("postMessage rejects a bad role or kind before any request", async () => {
  const { db, calls } = mk([]);
  await assert.rejects(db.postMessage("r", { role: "bot", kind: "text", body: "x" }), /role/);
  await assert.rejects(db.postMessage("r", { role: "ai", kind: "shout", body: "x" }), /kind/);
  assert.equal(calls.length, 0);
});

test("messages lists a run's messages oldest first, optionally since a time", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "m1" }] }, { status: 200, body: [] }]);
  assert.deepEqual(await db.messages("r&1"), [{ id: "m1" }]);
  assert.equal(calls[0].url, `${URL_}/rest/v1/idea_messages?run_id=eq.r%261&owner=eq.${OWNER}&order=at.asc&select=*`);
  await db.messages("r1", "2026-01-01T00:00:00.000Z");
  assert.equal(calls[1].url, `${URL_}/rest/v1/idea_messages?run_id=eq.r1&owner=eq.${OWNER}&at=gt.2026-01-01T00%3A00%3A00.000Z&order=at.asc&select=*`);
});

test("pendingAnswer returns the newest answered, unconsumed question (never a gate), or null", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "m" }] }, { status: 200, body: [] }]);
  assert.deepEqual(await db.pendingAnswer("r&1"), { id: "m" });
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].url, `${URL_}/rest/v1/idea_messages?run_id=eq.r%261&owner=eq.${OWNER}&kind=eq.question&answered_at=not.is.null&meta->>consumed=is.null&order=at.desc&limit=1&select=*`);
  assert.equal(await db.pendingAnswer("r1"), null);
});

test("consume marks the message's meta consumed, scoped by id and owner", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "m&1" }] }]);
  await db.consume({ id: "m&1", meta: { a: 1 } });
  const c = calls[0];
  assert.equal(c.method, "PATCH");
  assert.equal(c.url, `${URL_}/rest/v1/idea_messages?id=eq.m%261&owner=eq.${OWNER}`);
  assert.deepEqual(JSON.parse(c.body), { meta: { a: 1, consumed: true } });
  await db.consume({ id: "z", meta: null });
  assert.deepEqual(JSON.parse(calls[1].body), { meta: { consumed: true } });
});

test("heartbeat upserts the owner row", async () => {
  const { db, calls } = mk([{ status: 201, body: [] }]);
  await db.heartbeat();
  const c = calls[0];
  assert.equal(c.method, "POST");
  assert.equal(c.url, `${URL_}/rest/v1/idea_worker?on_conflict=owner`);
  assert.match(c.headers.Prefer, /resolution=merge-duplicates/);
  const b = JSON.parse(c.body);
  assert.equal(b.owner, OWNER); assert.ok(!Number.isNaN(Date.parse(b.seen_at)));
  assert.equal(b.version, "2"); assert.equal(Object.hasOwn(b, "paused"), false);
});

test("requeueRunning puts interrupted rows back in the queue", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "a" }, { id: "b" }] }]);
  assert.equal(await db.requeueRunning(), 2);
  assert.equal(calls[0].method, "PATCH");
  assert.equal(calls[0].url, `${URL_}/rest/v1/idea_runs?status=eq.running&owner=eq.${OWNER}`);
  assert.deepEqual(JSON.parse(calls[0].body), { status: "queued" });
});

test("get and update address one row by id", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "a", status: "cancelled" }] }, { status: 200, body: [{ id: "a", stage: "check" }] }]);
  assert.equal((await db.get("a")).status, "cancelled");
  assert.equal(calls[0].url, `${URL_}/rest/v1/idea_runs?id=eq.a&owner=eq.${OWNER}&select=*&limit=1`);
  assert.equal((await db.update("a", { stage: "check" })).stage, "check");
  assert.equal(calls[1].method, "PATCH");
  assert.equal(calls[1].url, `${URL_}/rest/v1/idea_runs?id=eq.a&owner=eq.${OWNER}`);
  assert.equal(calls[1].headers.Prefer, "return=representation");
});

test("every request carries apikey and Authorization", async () => {
  const { db, calls } = mk([]);
  await db.get("a"); await db.nextJob(); await db.heartbeat(); await db.requeueRunning(); await db.claim("a", "queued"); await db.update("a", {});
  assert.equal(calls.length, 7); // nextJob makes a second (waiting_reply) call when the queue is empty
  for (const c of calls) {
    assert.equal(c.headers.apikey, KEY);
    assert.equal(c.headers.Authorization, `Bearer ${KEY}`);
    assert.match(c.headers["Content-Type"] ?? "application/json", /json/);
  }
});

test("a non-2xx response throws with the status and never the key", async () => {
  const { db } = mk([{ status: 401, body: { message: "bad key " + KEY } }]);
  await assert.rejects(db.nextJob(), (e) => { assert.match(e.message, /401/); assert.ok(!e.message.includes(KEY)); return true; });
});

test("ids are url-encoded", async () => {
  const { db, calls } = mk([]);
  await db.get("a&b=c");
  assert.match(calls[0].url, /id=eq\.a%26b%3Dc/);
});

test("updateIf filters on the status and returns null when nothing matched", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "a" }] }, { status: 200, body: [] }]);
  assert.deepEqual(await db.updateIf("a", "eq.running", { stage: "x" }), { id: "a" });
  assert.equal(calls[0].method, "PATCH");
  assert.equal(calls[0].url, `${URL_}/rest/v1/idea_runs?id=eq.a&status=eq.running&owner=eq.${OWNER}`);
  assert.equal(await db.updateIf("a", "neq.cancelled", {}), null);
  assert.match(calls[1].url, /status=neq\.cancelled/);
});

test("network errors and 5xx are retried with backoff; the request has a timeout", async () => {
  const { db, calls } = mk([{ throw: "fetch failed" }, { status: 503, body: {} }, { status: 200, body: [{ id: "a" }] }]);
  assert.deepEqual(await db.nextJob(), { id: "a" });
  assert.equal(calls.length, 3);
  assert.ok(calls.every(c => c.signal instanceof AbortSignal));
});

test("4xx is not retried; persistent failure throws without the key", async () => {
  const a = mk([{ status: 400, body: {} }]);
  await assert.rejects(a.db.get("a"), /400/); assert.equal(a.calls.length, 1);
  const b = mk([{ throw: "down " + KEY }, { throw: "down" }, { throw: "down" }, { throw: "down" }]);
  await assert.rejects(b.db.get("a"), (e) => { assert.ok(!e.message.includes(KEY)); return /network error/.test(e.message); });
  assert.equal(b.calls.length, 4);
});

test("RPC workerKey mode routes through idea_worker_* RPCs and scrubs workerKey", async () => {
  const WK = "b".repeat(64);
  const calls = [];
  const resps = [
    { status: 200, body: { run: { id: "r1", status: "running" }, pre_status: "queued", reply_message: null } },
    { status: 200, body: [{ id: "r1", stage: "research" }] },
    { status: 200, body: [{ id: "m1", body: "hi" }] },
    { status: 200, body: { owner: OWNER, paused: false } },
    { status: 401, body: { message: "bad " + WK } },
  ];
  const fetch = async (url, opts) => {
    calls.push({ url, ...opts });
    const next = resps.shift() || { status: 200, body: [] };
    return { ok: next.status < 300, status: next.status, text: async () => JSON.stringify(next.body) };
  };
  const db = makeDb({ url: URL_, key: KEY, workerKey: WK, workerId: "w-test", fetch, backoffMs: 1 });
  const hit = await db.claimNext();
  assert.equal(hit.preStatus, "queued");
  assert.equal(hit.run.id, "r1");
  assert.match(calls[0].url, /rpc\/idea_worker_claim_next$/);
  await db.updateIf("r1", "eq.running", { stage: "research" });
  assert.match(calls[1].url, /rpc\/idea_worker_update_run$/);
  assert.deepEqual(JSON.parse(calls[1].body).p_expected_statuses, ["running"]);
  await db.postMessage("r1", { role: "system", kind: "status", body: "hi" });
  assert.match(calls[2].url, /rpc\/idea_worker_post_message$/);
  await db.heartbeat();
  assert.match(calls[3].url, /rpc\/idea_worker_heartbeat$/);
  await assert.rejects(db.heartbeat(), (e) => {
    assert.ok(!e.message.includes(WK), "workerKey must be scrubbed");
    assert.ok(!e.message.includes(KEY), "anon key must be scrubbed");
    return /401/.test(e.message);
  });
});
