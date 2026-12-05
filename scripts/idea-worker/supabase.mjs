// Minimal PostgREST client for the idea worker. Uses the service key, so every query is
// scoped to the owner explicitly (the service key bypasses RLS). No dependencies.

export const WORKER_VERSION = "2";
const MESSAGE_ROLES = ["ai", "user", "system"];
const MESSAGE_KINDS = ["text", "question", "gate", "status", "note"];
const MAX_BODY = 4000;

export function makeDb({ url, key, owner, fetch = globalThis.fetch, backoffMs = 500, attempts = 4, timeoutMs = 15000 }) {
  const base = String(url).replace(/\/+$/, "") + "/rest/v1/";
  const own = `owner=eq.${encodeURIComponent(owner)}`;
  const enc = encodeURIComponent;

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Retries network errors and 5xx with exponential backoff; 4xx fail at once. Each try times out.
  async function req(path, { method = "GET", body, prefer } = {}) {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
    if (prefer) headers.Prefer = prefer;
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await wait(backoffMs * 2 ** (i - 1));
      let res;
      try {
        res = await fetch(base + path, { method, headers, signal: AbortSignal.timeout(timeoutMs), body: body === undefined ? undefined : JSON.stringify(body) });
      } catch (e) {
        lastErr = new Error(`Supabase ${method} ${path.split("?")[0]} network error: ${String(e.message || e.name).split(key).join("[key]")}`);
        continue;
      }
      if (res.ok) {
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      }
      let detail = "";
      try { detail = String(await res.text()).split(key).join("[key]").slice(0, 200); } catch { /* no body */ }
      lastErr = new Error(`Supabase ${method} ${path.split("?")[0]} failed: ${res.status}${detail ? " " + detail : ""}`);
      if (res.status < 500) throw lastErr;
    }
    throw lastErr;
  }

  // newest answered question that the worker hasn't consumed yet. Gate answers travel on the run
  // row, so a gate message must never be matched here (it would auto-answer the next question).
  async function pendingAnswer(runId) {
    const rows = await req(`idea_messages?run_id=eq.${enc(runId)}&${own}&kind=eq.question&answered_at=not.is.null&meta->>consumed=is.null&order=at.desc&limit=1&select=*`);
    return rows[0] ?? null;
  }

  return {
    async get(id) {
      const rows = await req(`idea_runs?id=eq.${enc(id)}&${own}&select=*&limit=1`);
      return rows[0] ?? null;
    },
    async update(id, fields) {
      const rows = await req(`idea_runs?id=eq.${enc(id)}&${own}`, { method: "PATCH", body: fields, prefer: "return=representation" });
      return rows[0] ?? null;
    },
    // update only while the row's status matches, e.g. "eq.running" or "neq.cancelled".
    // Returns the row, or null when nothing matched (cancelled or deleted meanwhile).
    async updateIf(id, statusFilter, fields) {
      const rows = await req(`idea_runs?id=eq.${enc(id)}&status=${statusFilter}&${own}`, { method: "PATCH", body: fields, prefer: "return=representation" });
      return rows[0] ?? null;
    },
    // conditional update: only the first caller wins, so a claim can't be taken twice.
    // Claiming also clears retry_after (a stale value would block the next re-queue check).
    async claim(id, fromStatus) {
      const rows = await req("rpc/claim_idea_run", {
        method: "POST", body: { p_owner: owner, p_id: id, p_status: fromStatus },
      });
      return rows[0] ?? null;
    },
    async isPaused() {
      const rows = await req(`idea_worker?${own}&select=paused&limit=1`);
      return rows[0]?.paused ?? true;
    },
    // Oldest due queued/answered run; failing that, a waiting_reply run whose question has been answered.
    async nextJob() {
      const due = `or=(retry_after.is.null,retry_after.lte.${enc(new Date().toISOString())})`;
      const rows = await req(`idea_runs?status=in.(queued,answered)&${own}&${due}&order=created_at.asc&limit=1&select=*`);
      if (rows[0]) return rows[0];
      const waiting = await req(`idea_runs?status=eq.waiting_reply&${own}&order=created_at.asc&limit=20&select=*`);
      if (!waiting.length) return null;
      // one query for all answered, unconsumed questions; newest first, so the first hit per run wins
      const ids = waiting.map(r => r.id).join(",");
      const msgs = await req(`idea_messages?${own}&kind=eq.question&answered_at=not.is.null&meta->>consumed=is.null&run_id=in.(${ids})&order=at.desc&select=*`);
      const newest = new Map();
      for (const m of msgs) if (!newest.has(m.run_id)) newest.set(m.run_id, m);
      for (const row of waiting) if (newest.has(row.id)) return { ...row, _reply: newest.get(row.id) };
      return null;
    },
    async postMessage(runId, { role, kind, body, options = null, meta = null }) {
      if (!MESSAGE_ROLES.includes(role)) throw new Error(`postMessage: invalid role ${JSON.stringify(role)}`);
      if (!MESSAGE_KINDS.includes(kind)) throw new Error(`postMessage: invalid kind ${JSON.stringify(kind)}`);
      const rows = await req("idea_messages", { method: "POST", prefer: "return=representation",
        body: { owner, run_id: runId, role, kind, body: String(body ?? "").slice(0, MAX_BODY), options, meta } });
      return rows[0] ?? null;
    },
    async messages(runId, sinceIso = null) {
      const since = sinceIso ? `&at=gt.${enc(sinceIso)}` : "";
      return req(`idea_messages?run_id=eq.${enc(runId)}&${own}${since}&order=at.asc&select=*`);
    },
    pendingAnswer,
    async consume(msg) {
      const rows = await req(`idea_messages?id=eq.${enc(msg.id)}&${own}`,
        { method: "PATCH", body: { meta: { ...(msg.meta || {}), consumed: true } }, prefer: "return=representation" });
      return rows[0] ?? null;
    },
    async heartbeat() {
      await req("idea_worker?on_conflict=owner", { method: "POST",
        body: { owner, seen_at: new Date().toISOString(), version: WORKER_VERSION },
        prefer: "resolution=merge-duplicates,return=minimal" });
    },
    async requeueRunning() {
      const rows = await req(`idea_runs?status=eq.running&${own}`, { method: "PATCH", body: { status: "queued" }, prefer: "return=representation" });
      return rows.length;
    },
  };
}
