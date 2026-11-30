// Minimal PostgREST client for the idea worker. Uses the service key, so every query is
// scoped to the owner explicitly (the service key bypasses RLS). No dependencies.

export const WORKER_VERSION = "1";

export function makeDb({ url, key, owner, fetch = globalThis.fetch }) {
  const base = String(url).replace(/\/+$/, "") + "/rest/v1/";
  const own = `owner=eq.${encodeURIComponent(owner)}`;
  const enc = encodeURIComponent;

  async function req(path, { method = "GET", body, prefer } = {}) {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) {
      let detail = "";
      try { detail = String(await res.text()).split(key).join("[key]").slice(0, 200); } catch { /* no body */ }
      throw new Error(`Supabase ${method} ${path.split("?")[0]} failed: ${res.status}${detail ? " " + detail : ""}`);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : [];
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
