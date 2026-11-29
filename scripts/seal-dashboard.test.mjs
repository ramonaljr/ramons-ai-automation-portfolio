// scripts/seal-dashboard.test.mjs  — run: node --test scripts/seal-dashboard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { seal, unseal, readPayload, writePayload } from "./seal-dashboard.mjs";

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
