import test from "node:test";
import assert from "node:assert/strict";
import { statSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPlist, xmlEscape, writePlist, LABEL } from "./launchd.mjs";

const opts = { node: "/usr/local/bin/node", repo: "/Users/x/Developer/Ramon's AI <Automation> & Portfolio", home: "/Users/x", path: "/opt/homebrew/bin:/usr/bin" };

test("xmlEscape escapes the five XML characters", () => {
  assert.equal(xmlEscape(`a&b<c>d"e'f`), "a&amp;b&lt;c&gt;d&quot;e&apos;f");
});

test("plist has the label, program arguments, working dir, keepalive, logs and PATH, all escaped", () => {
  const p = buildPlist(opts);
  assert.equal(LABEL, "com.ramonvallejera.idea-worker");
  assert.match(p, /<key>Label<\/key>\s*<string>com\.ramonvallejera\.idea-worker<\/string>/);
  assert.match(p, /<key>ProgramArguments<\/key>\s*<array>\s*<string>\/usr\/local\/bin\/node<\/string>\s*<string>[^<]*scripts\/idea-worker\/main\.mjs<\/string>\s*<\/array>/);
  assert.ok(p.includes("Ramon&apos;s AI &lt;Automation&gt; &amp; Portfolio/scripts/idea-worker/main.mjs"));
  assert.match(p, /<key>WorkingDirectory<\/key>\s*<string>[^<]*Portfolio<\/string>/);
  assert.match(p, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(p, /<key>KeepAlive<\/key>\s*<true\/>/);
  assert.match(p, /<key>StandardOutPath<\/key>\s*<string>\/Users\/x\/Library\/Logs\/idea-worker\.log<\/string>/);
  assert.match(p, /<key>StandardErrorPath<\/key>\s*<string>\/Users\/x\/Library\/Logs\/idea-worker\.log<\/string>/);
  assert.match(p, /<key>PATH<\/key>\s*<string>\/opt\/homebrew\/bin:\/usr\/bin<\/string>/);
  assert.ok(!/Ramon's AI <Automation>/.test(p), "raw unescaped path leaked into the plist");
});

test("the plist never contains env secrets", () => {
  const p = buildPlist(opts);
  assert.ok(!/SERVICE_ROLE|SUPABASE/.test(p));
});

test("plist asks launchd for a 30s graceful exit, a 10s throttle and background priority", () => {
  const p = buildPlist(opts);
  assert.match(p, /<key>ExitTimeOut<\/key>\s*<integer>30<\/integer>/);
  assert.match(p, /<key>ThrottleInterval<\/key>\s*<integer>10<\/integer>/);
  assert.match(p, /<key>ProcessType<\/key>\s*<string>Background<\/string>/);
});

test("writePlist creates the file with mode 0600, even over an existing looser file", () => {
  const f = join(mkdtempSync(join(tmpdir(), "pl-")), "x.plist");
  writePlist(f, "a"); assert.equal(statSync(f).mode & 0o777, 0o600);
  writePlist(f, "b"); assert.equal(statSync(f).mode & 0o777, 0o600);
});
