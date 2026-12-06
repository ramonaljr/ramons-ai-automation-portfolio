// Unseal / seal the dashboard app script in public/dashboard/index.html.
//   node scripts/seal-dashboard.mjs unseal   → dashboard-src/app.js (git-ignored)
//   node scripts/seal-dashboard.mjs seal     → re-encrypts dashboard-src/app.js into the page
// Key: DASHBOARD_CONTENT_KEY (64 hex chars, = desk_keys.content_key) from the env or .env.local.
// The key is never printed.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { Script } from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PAGE = join(ROOT, "public/dashboard/index.html");
const SRC = join(ROOT, "dashboard-src/app.js");
const RE = /(<script type="application\/octet-stream" id="rv-payload">)([\s\S]*?)(<\/script>)/;

function keyBytes(hex) {
  if (!/^[0-9a-fA-F]{64}$/.test(String(hex || "").trim())) throw new Error("DASHBOARD_CONTENT_KEY must be 64 hex characters");
  return Buffer.from(hex.trim(), "hex");
}
export function seal(text, hex) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyBytes(hex), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]).toString("base64");
}
export function unseal(b64, hex) {
  const all = Buffer.from(b64.trim(), "base64");
  const d = createDecipheriv("aes-256-gcm", keyBytes(hex), all.subarray(0, 12));
  d.setAuthTag(all.subarray(all.length - 16));
  return Buffer.concat([d.update(all.subarray(12, all.length - 16)), d.final()]).toString("utf8");
}
export function readPayload(html) {
  const m = html.match(RE);
  if (!m) throw new Error("no #rv-payload script in the page");
  return m[2];
}
export function writePayload(html, b64) {
  if (!RE.test(html)) throw new Error("no #rv-payload script in the page");
  return html.replace(RE, (_, a, __, c) => a + b64 + c);
}
export function parseEnvKey(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.includes("DASHBOARD_CONTENT_KEY"));
  for (const line of lines) {
    const m = line.match(/^\s*(?:export\s+)?DASHBOARD_CONTENT_KEY\s*=\s*(?:"([0-9a-fA-F]+)"|'([0-9a-fA-F]+)'|([0-9a-fA-F]+))\s*(?:#.*)?$/);
    if (m) return m[1] || m[2] || m[3];
  }
  if (lines.length) throw new Error("DASHBOARD_CONTENT_KEY in .env.local could not be read");
  return null;
}
// Parse any KEY=value lines (dotenv style). Used by the idea worker; it never logs values.
export function parseEnv(text) {
  const out = {};
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const rest = m[2];
    const q = rest.match(/^(?:"([^"]*)"|'([^']*)')/);
    out[m[1]] = q ? (q[1] ?? q[2]) : rest.replace(/\s+#.*$/, "").trim();
  }
  return out;
}
function loadKey() {
  if (process.env.DASHBOARD_CONTENT_KEY) return process.env.DASHBOARD_CONTENT_KEY;
  const f = join(ROOT, ".env.local");
  if (existsSync(f)) {
    const k = parseEnvKey(readFileSync(f, "utf8"));
    if (k) return k;
  }
  throw new Error("DASHBOARD_CONTENT_KEY is not set (add it to .env.local)");
}
function cli(cmd) {
  const key = loadKey();
  if (cmd === "unseal") {
    mkdirSync(dirname(SRC), { recursive: true });
    writeFileSync(SRC, unseal(readPayload(readFileSync(PAGE, "utf8")), key));
    console.log("wrote dashboard-src/app.js");
  } else if (cmd === "seal") {
    const html = readFileSync(PAGE, "utf8");
    const src = readFileSync(SRC, "utf8");
    new Script(src, { filename: "dashboard-src/app.js" });
    const out = writePayload(html, seal(src, key));
    if (unseal(readPayload(out), key) !== src) throw new Error("seal check failed");
    writeFileSync(PAGE + ".tmp", out);
    renameSync(PAGE + ".tmp", PAGE);
    console.log("sealed dashboard-src/app.js into public/dashboard/index.html");
  } else {
    throw new Error("usage: node scripts/seal-dashboard.mjs unseal|seal");
  }
}
if (process.argv[1] && existsSync(process.argv[1]) && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  try { cli(process.argv[2]); } catch (e) { console.error("ERROR: " + e.message); process.exit(1); }
}
