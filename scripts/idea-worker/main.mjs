// The idea worker: polls Supabase for queued idea runs and advances them with claude -p.
// Usage: node scripts/idea-worker/main.mjs   (normally started by launchd; see launchd.mjs)
// Reads .env.local (or the environment). Never prints any value from it.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { parseEnv } from "../seal-dashboard.mjs";
import { makeDb } from "./supabase.mjs";
import { runWorker, models, REPO } from "./lib.mjs";

const file = join(REPO, ".env.local");
const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
const env = { ...fromFile, ...process.env };
const get = (k) => env[k] || "";

const url = get("NEXT_PUBLIC_SUPABASE_URL");
const workerKey = get("IDEA_WORKER_KEY");
const anonKey = get("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const serviceKey = get("SUPABASE_SERVICE_ROLE_KEY");
const owner = get("IDEA_OWNER_ID");

if (!url || !(workerKey && anonKey) && !(serviceKey && owner)) {
  console.error("Missing in .env.local: set NEXT_PUBLIC_SUPABASE_URL + IDEA_WORKER_KEY + NEXT_PUBLIC_SUPABASE_ANON_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY + IDEA_OWNER_ID)");
  process.exit(1);
}

if (!workerKey) {
  console.warn("Notice: running with legacy SUPABASE_SERVICE_ROLE_KEY. Apply the Ideas RPC migration and switch to IDEA_WORKER_KEY + NEXT_PUBLIC_SUPABASE_ANON_KEY.");
}

const workerId = `${hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`;
const db = workerKey && anonKey
  ? makeDb({ url, key: anonKey, workerKey, workerId })
  : makeDb({ url, key: serviceKey, owner });
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

const ac = new AbortController();
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { log(`${sig}: finishing the current step, then exiting`); ac.abort(); });

for (const ev of ["uncaughtException", "unhandledRejection"]) {
  process.on(ev, (err) => {
    log(`${ev}: ${err?.message ?? err}; shutting down`);
    ac.abort();
    setTimeout(() => process.exit(1), 15000).unref();
  });
}

const M = models(env);
log(`idea worker started (orchestrator ${M.orch}, worker ${M.work}, light ${M.light})`);
await runWorker({ db, deps: { db, log, models: M, env }, log, signal: ac.signal });
log("idea worker stopped");
process.exit(0);
