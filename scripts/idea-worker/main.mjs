// The idea worker: polls Supabase for queued idea runs and advances them with claude -p.
// Usage: node scripts/idea-worker/main.mjs   (normally started by launchd; see launchd.mjs)
// Reads .env.local (or the environment). Never prints any value from it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "../seal-dashboard.mjs";
import { makeDb } from "./supabase.mjs";
import { runWorker, models, REPO } from "./lib.mjs";

const REQUIRED = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "IDEA_OWNER_ID"];

const file = join(REPO, ".env.local");
const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
const get = (k) => process.env[k] || fromFile[k] || "";

const missing = REQUIRED.filter((k) => !get(k));
if (missing.length) {
  console.error(`Missing in .env.local: ${missing.join(", ")}`);
  process.exit(1);
}

const db = makeDb({ url: get("NEXT_PUBLIC_SUPABASE_URL"), key: get("SUPABASE_SERVICE_ROLE_KEY"), owner: get("IDEA_OWNER_ID") });
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

const ac = new AbortController();
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { log(`${sig}: finishing the current step, then exiting`); ac.abort(); });

for (const ev of ["uncaughtException", "unhandledRejection"]) {
  process.on(ev, (err) => { log(`${ev}: ${err?.message ?? err}; shutting down`); ac.abort(); });
}

const M = models();
log(`idea worker started (orchestrator ${M.orch}, worker ${M.work}, light ${M.light})`);
await runWorker({ db, deps: { db, log }, log, signal: ac.signal });
log("idea worker stopped");
process.exit(0);
