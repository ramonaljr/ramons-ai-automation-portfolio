// Minimal PostgREST client for the idea worker. Uses the service key, so every query is
// scoped to the owner explicitly (the service key bypasses RLS). No dependencies.

export const WORKER_VERSION = "1";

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
    // conditional update: only the first caller wins, so a claim can't be taken twice
    async claim(id, fromStatus) {
      const rows = await req(`idea_runs?id=eq.${enc(id)}&status=eq.${enc(fromStatus)}&${own}`,
        { method: "PATCH", body: { status: "running" }, prefer: "return=representation" });
      return rows[0] ?? null;
    },
    async nextJob() {
      const rows = await req(`idea_runs?status=in.(queued,answered)&${own}&order=created_at.asc&limit=1&select=*`);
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
