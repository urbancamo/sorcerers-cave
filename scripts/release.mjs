#!/usr/bin/env node
// Release to production: bump the version, tag it, deploy with `vercel --prod`, then publish a GitHub Release.
//
//   pnpm release <patch|minor|x.y.z> [--dry-run]
//
// Runs only from a clean `main` that matches GitHub. Nothing is pushed until the deploy has succeeded: if the build fails, the
// version commit and tag are taken back off `main` and production keeps running the previous release. See docs/deployment/releasing.md.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const PKG = "apps/web/package.json"; // the version the game shows (vite.config.ts reads it)
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const bump = args.find((a) => !a.startsWith("--"));

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const run = (cmd, a) => { const r = spawnSync(cmd, a, { stdio: "inherit" }); return r.status === 0; };
const fail = (msg) => { console.error(`\n✖ ${msg}`); process.exit(1); };

if (!bump) fail("Say which version: pnpm release <patch|minor|x.y.z> [--dry-run]");

// 1. Only a clean main that matches GitHub is released.
if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") fail("Switch to main first (merge dev into main when it is ready).");
if (git("status", "--porcelain")) fail("There are uncommitted changes. Commit or stash them first.");
git("fetch", "--quiet", "--tags", "origin");
if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) fail("main does not match origin/main. Pull or push first.");

// 2. The next version.
const pkgText = readFileSync(PKG, "utf8");
const current = JSON.parse(pkgText).version;
const [maj, min, pat] = current.split(".").map(Number);
const next = bump === "patch" ? `${maj}.${min}.${pat + 1}`
  : bump === "minor" ? `${maj}.${min + 1}.0`
  : /^\d+\.\d+\.\d+$/.test(bump) ? bump
  : fail(`"${bump}" is not patch, minor or a version like 0.1.0.`);
const tag = `v${next}`;
if (git("tag", "--list", tag)) fail(`The tag ${tag} already exists.`);
const previous = git("tag", "--list", "v*", "--sort=-v:refname").split("\n")[0] || "(none)";

console.log(`Releasing ${tag} (was ${current}; previous tag ${previous}) from ${git("rev-parse", "--short", "HEAD")}.`);
if (dryRun) {
  console.log("Dry run: would commit the version, tag it, run `vercel --prod`, push main and the tag, and create the GitHub Release.");
  process.exit(0);
}

// 3. Commit the version and tag it, locally only.
writeFileSync(PKG, pkgText.replace(`"version": "${current}"`, `"version": "${next}"`));
git("commit", "--quiet", "-m", `release: ${tag}`, "--", PKG);
git("tag", "-a", tag, "-m", `Release ${tag}`);
const sha = git("rev-parse", "HEAD");

// 4. Deploy. The upload has no .git, so the commit is passed in for the build ID.
console.log(`\nDeploying ${tag} to production…`);
const deploy = spawnSync("vercel", ["--prod", "--yes", "--build-env", `BUILD_SHA=${sha}`], { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" });
process.stdout.write(deploy.stdout ?? "");
if (deploy.status !== 0) {
  git("tag", "-d", tag);
  git("reset", "--keep", "HEAD~1");
  fail(`The deploy failed, so ${tag} was not released: the version commit and tag were removed and production is unchanged.`);
}
const url = (deploy.stdout.match(/https:\/\/\S+\.vercel\.app/g) ?? []).pop();

// 5. Push the version commit and the tag together, then publish the release.
if (!run("git", ["push", "--atomic", "origin", "main", `refs/tags/${tag}`])) {
  fail(`${tag} is live, but pushing it to GitHub failed. Run: git push --atomic origin main refs/tags/${tag}, then gh release create ${tag} --generate-notes`);
}
const notes = `Deployed to production: https://sorcerers-cave.vercel.app${url ? ` (deployment ${url})` : ""}.`;
if (!run("gh", ["release", "create", tag, "--title", tag, "--generate-notes", "--notes", notes])) {
  fail(`${tag} is live and pushed, but creating the GitHub Release failed. Run: gh release create ${tag} --generate-notes`);
}
console.log(`\n✔ ${tag} released. Merge main back into dev so the dev site shows the new version: git checkout dev && git merge main && git push`);
