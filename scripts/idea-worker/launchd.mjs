// Install / uninstall the launchd agent that keeps the idea worker running.
// Usage: node scripts/idea-worker/launchd.mjs install|uninstall
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO } from "./lib.mjs";

export const LABEL = "com.ramonvallejera.idea-worker";

export const xmlEscape = (s) => String(s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function buildPlist({ node, repo, home, path }) {
  const e = xmlEscape;
  const log = join(home, "Library", "Logs", "idea-worker.log");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${e(LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${e(node)}</string>
    <string>${e(join(repo, "scripts", "idea-worker", "main.mjs"))}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${e(repo)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ExitTimeOut</key>
  <integer>30</integer>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${e(log)}</string>
  <key>StandardErrorPath</key>
  <string>${e(log)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${e(path)}</string>
  </dict>
</dict>
</plist>
`;
}

export function writePlist(file, content) {
  writeFileSync(file, content, { mode: 0o600 });
  chmodSync(file, 0o600);
}

const plistPath = () => join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
const domain = () => `gui/${process.getuid()}`;
const bootout = () => { try { execFileSync("launchctl", ["bootout", `${domain()}/${LABEL}`], { stdio: "ignore" }); } catch { /* not loaded */ } };

function cli(cmd) {
  const file = plistPath();
  if (cmd === "install") {
    mkdirSync(join(homedir(), "Library", "LaunchAgents"), { recursive: true });
    mkdirSync(join(homedir(), "Library", "Logs"), { recursive: true });
    writePlist(file, buildPlist({ node: process.execPath, repo: REPO, home: homedir(), path: process.env.PATH || "/usr/bin:/bin" }));
    bootout();
    execFileSync("launchctl", ["bootstrap", domain(), file], { stdio: "inherit" });
    console.log(`installed ${LABEL}; log: ~/Library/Logs/idea-worker.log`);
  } else if (cmd === "uninstall") {
    bootout();
    if (existsSync(file)) unlinkSync(file);
    console.log(`uninstalled ${LABEL}`);
  } else {
    throw new Error("usage: node scripts/idea-worker/launchd.mjs install|uninstall");
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  try { cli(process.argv[2]); } catch (e) { console.error("ERROR: " + e.message); process.exit(1); }
}
