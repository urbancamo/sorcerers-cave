#!/usr/bin/env node
// Copy the short-story prompts from the dev backend to production.
//
//   pnpm copy-story-prompts [--dry-run]
//
// Copies every dev prompt version NEWER than production's newest, keeping its version number, so production's prompt in use becomes
// dev's newest. Rows already on production are never changed. Stories always use the highest version, so the copy takes effect at once.
// See docs/deployment/story-prompts.md.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/web"); // the Convex project
const dryRun = process.argv.includes("--dry-run");

const convex = (args) => execFileSync("npx", ["convex", ...args], { cwd: WEB, encoding: "utf8", stdio: ["inherit", "pipe", "pipe"] });
const prompts = (prod) =>
  convex(["data", "storyPrompts", "--limit", "1000", "--format", "jsonLines", ...(prod ? ["--prod"] : [])])
    .split("\n").filter((l) => l.trim().startsWith("{")).map((l) => JSON.parse(l));
const fail = (msg) => { console.error(`\n✖ ${msg}`); process.exit(1); };

const dev = prompts(false);
const prod = prompts(true);
const prodTop = Math.max(0, ...prod.map((p) => p.version));
const devTop = Math.max(0, ...dev.map((p) => p.version));
const label = (p) => `v${p.version}${p.note ? ` "${p.note}"` : ""}`;

console.log(`dev: ${dev.length} version(s), newest v${devTop}.  production: ${prod.length} version(s), newest ${prodTop ? `v${prodTop}` : "none (the built-in default)"}.`);
const toCopy = dev.filter((p) => p.version > prodTop).sort((a, b) => a.version - b.version);
if (toCopy.length === 0) {
  console.log(prodTop >= devTop && prodTop > 0
    ? "Nothing to copy: production already has a version as new as dev's newest. (If production was edited directly, make the same edit on dev.)"
    : "Nothing to copy: dev has no prompt versions.");
  process.exit(0);
}

// Only the prompt's own fields: production gives each row a new _id, and createdBy names a dev user that does not exist there.
const rows = toCopy.map(({ _id, _creationTime, createdBy, ...rest }) => rest);
console.log(`Copying ${toCopy.map(label).join(", ")} to production. v${toCopy.at(-1).version} becomes the prompt in use.`);
if (dryRun) { console.log("Dry run: nothing written."); process.exit(0); }

const dir = mkdtempSync(join(tmpdir(), "story-prompts-"));
try {
  const file = join(dir, "storyPrompts.jsonl");
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  execFileSync("npx", ["convex", "import", "--table", "storyPrompts", "--append", "--prod", "--yes", file], { cwd: WEB, stdio: "inherit" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const after = Math.max(0, ...prompts(true).map((p) => p.version));
if (after !== toCopy.at(-1).version) fail(`The import ran, but production's newest version is v${after}, not v${toCopy.at(-1).version}. Check the admin Stories tab.`);
console.log(`\n✔ Production now uses story prompt v${after}.`);
