// scripts/seal-dashboard.test.mjs  — run: node --test scripts/seal-dashboard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { seal, unseal, readPayload, writePayload, parseEnvKey, parseEnv } from "./seal-dashboard.mjs";

const key = randomBytes(32).toString("hex");
const page = (p) => `<html><body><script type="application/octet-stream" id="rv-payload">${p}</script></body></html>`;

test("round trip", () => {
  const src = "console.log('héllo <b>');";
  assert.equal(unseal(seal(src, key), key), src);
});
test("fresh iv each time", () => assert.notEqual(seal("x", key), seal("x", key)));
test("wrong key fails", () => assert.throws(() => unseal(seal("x", key), randomBytes(32).toString("hex"))));
test("bad key format rejected", () => assert.throws(() => seal("x", "abc"), /64 hex/));
test("read/write payload in page", () => {
  const html = writePayload(page("OLD"), "NEW");
  assert.equal(readPayload(html), "NEW");
  assert.throws(() => readPayload("<html></html>"), /rv-payload/);
});
test("round-trips through the real page's payload tag shape (multi-line, surrounding markup)", () => {
  // Same tag markup as public/dashboard/index.html, with a fake placeholder payload.
  const shell = '<body>\n<script src="/dashboard/config.js"></script>\n<script type="application/octet-stream" id="rv-payload">PLACEHOLDER</script>\n<script>var after = 1;</script>\n</body>';
  const sealed = seal("window.x = 1;", key);
  const html = writePayload(shell, sealed);
  assert.equal(readPayload(html), sealed);
  assert.equal(unseal(readPayload(html), key), "window.x = 1;");
  assert.ok(html.includes('<script src="/dashboard/config.js"></script>'));
  assert.ok(html.includes("<script>var after = 1;</script>"));
});

test("cli runs when invoked through a symlinked path", () => {
  const dir = mkdtempSync(join(tmpdir(), "seal-link-"));
  const link = join(dir, "seal-link.mjs");
  symlinkSync(join(dirname(fileURLToPath(import.meta.url)), "seal-dashboard.mjs"), link);
  const r = spawnSync(process.execPath, [link, "bogus"], {
    env: { ...process.env, DASHBOARD_CONTENT_KEY: randomBytes(32).toString("hex") }, encoding: "utf8",
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage/);
});

test("parseEnvKey accepts plain, export, quotes and trailing comments", () => {
  const k = "ab".repeat(32);
  assert.equal(parseEnvKey(`DASHBOARD_CONTENT_KEY=${k}\n`), k);
  assert.equal(parseEnvKey(`export DASHBOARD_CONTENT_KEY=${k}`), k);
  assert.equal(parseEnvKey(`DASHBOARD_CONTENT_KEY="${k}"`), k);
  assert.equal(parseEnvKey(`DASHBOARD_CONTENT_KEY='${k}'`), k);
  assert.equal(parseEnvKey(`OTHER=1\nexport DASHBOARD_CONTENT_KEY='${k}'  # desk key\n`), k);
  assert.equal(parseEnvKey(`DASHBOARD_CONTENT_KEY=${k} # c`), k);
});
test("parseEnvKey: absent -> null, unreadable line -> throws", () => {
  assert.equal(parseEnvKey("OTHER=1\n"), null);
  assert.equal(parseEnvKey(""), null);
  assert.throws(() => parseEnvKey("DASHBOARD_CONTENT_KEY=notahexkey"), /could not be read/);
  assert.throws(() => parseEnvKey('DASHBOARD_CONTENT_KEY="abc'), /could not be read/);
});

test("parseEnv reads any key: plain, export, quotes, comments, blank lines, CRLF", () => {
  const env = parseEnv([
    "# a comment", "", "PLAIN=abc", "export EXPORTED=def", 'DOUBLE="x y"', "SINGLE='p q'",
    "TRAIL=val # note", 'QUOTED_HASH="a # b"', "EMPTY=", "  SPACED  =  spaced  ", "BAD LINE", "1BAD=x", "WITH_EQ=a=b",
  ].join("\r\n"));
  assert.deepEqual(env, { PLAIN: "abc", EXPORTED: "def", DOUBLE: "x y", SINGLE: "p q", TRAIL: "val",
    QUOTED_HASH: "a # b", EMPTY: "", SPACED: "spaced", WITH_EQ: "a=b" });
});
test("parseEnv: later duplicates win and empty input gives an empty object", () => {
  assert.deepEqual(parseEnv("A=1\nA=2"), { A: "2" });
  assert.deepEqual(parseEnv(""), {});
  assert.deepEqual(parseEnv(undefined), {});
});

test("pilot check-ins preserve other weeks and reject a stale run version", async () => {
  const html = readFileSync(new URL("../public/dashboard/index.html", import.meta.url), "utf8");
  const start = html.indexOf("  var ideaRows =");
  const end = html.indexOf("  /* ---------- desk settings", start);
  assert.ok(start >= 0 && end > start);
  const weekOne = { week: 1, observed_at: "2026-12-01", measures: [{ kpi: "Response time", value: 0 }] };
  const weekFour = { week: 4, observed_at: "2026-12-22", measures: [{ kpi: "Response time", value: 5 }] };
  let stored = {
    id: "run-1", run: "fixture", status: "done", updated_at: "old",
    input: { flow: "outcome", pilot_checkins: [weekOne] },
  };
  const requests = [];
  const adapter = runInNewContext(html.slice(start, end) + "\n({ideas,loadIdeas,seed:row=>ideaRows.push(ideaDoc(row))})", {
    api: async (path, options) => {
      if (options?.method !== "PATCH") return [stored];
      const query = new URL(path, "https://test.invalid").searchParams;
      requests.push(query);
      if (query.get("updated_at") !== "eq." + stored.updated_at) return [];
      stored = { ...stored, ...JSON.parse(options.body), updated_at: "new" };
      return [stored];
    },
    document: { addEventListener() {}, visibilityState: "visible" },
    clearTimeout() {}, json: x => x, console,
  });
  adapter.seed(stored);
  assert.equal(await adapter.ideas.savePilot("run-1", "old", weekFour), true);
  assert.equal(requests[0].get("status"), "eq.done");
  assert.deepEqual(stored.input, { flow: "outcome", pilot_checkins: [weekOne, weekFour] });
  assert.equal(await adapter.ideas.savePilot("run-1", "old", weekFour), false);
  assert.equal(requests.length, 1);
  stored = { ...stored, updated_at: "changed-elsewhere" };
  assert.equal(await adapter.ideas.savePilot("run-1", "new", { ...weekFour, measures: [] }), false);
  assert.equal(requests[1].get("updated_at"), "eq.new");
  assert.deepEqual(stored.input.pilot_checkins, [weekOne, weekFour]);
});
