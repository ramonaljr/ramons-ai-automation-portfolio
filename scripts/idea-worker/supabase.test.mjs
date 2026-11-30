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

test("claim sends a conditional PATCH and returns the row, or null when lost", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "a", status: "running" }] }, { status: 200, body: [] }]);
  assert.deepEqual(await db.claim("a", "queued"), { id: "a", status: "running" });
  const c = calls[0];
  assert.equal(c.method, "PATCH");
  assert.equal(c.url, `${URL_}/rest/v1/idea_runs?id=eq.a&status=eq.queued&owner=eq.${OWNER}`);
  assert.equal(c.headers.Prefer, "return=representation");
  assert.deepEqual(JSON.parse(c.body), { status: "running" });
  assert.equal(await db.claim("a", "queued"), null);
});

test("nextJob reads the oldest queued or answered row for the owner", async () => {
  const { db, calls } = mk([{ status: 200, body: [{ id: "x" }] }, { status: 200, body: [] }]);
  assert.deepEqual(await db.nextJob(), { id: "x" });
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].url, `${URL_}/rest/v1/idea_runs?status=in.(queued,answered)&owner=eq.${OWNER}&order=created_at.asc&limit=1&select=*`);
  assert.equal(await db.nextJob(), null);
});

test("heartbeat upserts the owner row", async () => {
  const { db, calls } = mk([{ status: 201, body: [] }]);
  await db.heartbeat();
  const c = calls[0];
  assert.equal(c.method, "POST");
  assert.equal(c.url, `${URL_}/rest/v1/idea_worker?on_conflict=owner`);
  assert.match(c.headers.Prefer, /resolution=merge-duplicates/);
  const b = JSON.parse(c.body);
  assert.equal(b.owner, OWNER); assert.ok(!Number.isNaN(Date.parse(b.seen_at))); assert.ok(b.version);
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
  assert.equal(calls.length, 6);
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
