// Copy the canonical asset set into apps/web/public/assets so Vite serves it at /assets.
// The copy is gitignored; the build runs this (package.json "build"), and `pnpm --filter web sync-assets` refreshes it by hand.
import { cpSync, mkdirSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const src = resolve(repoRoot, "docs/assets");
const dest = resolve(here, "../public/assets");

// A `vercel --prod` upload leaves out docs/ (.vercelignore) and brings the local public/assets instead: nothing to copy, keep that.
if (!existsSync(resolve(src, "manifest.json"))) {
  if (!existsSync(resolve(dest, "cards")) || readdirSync(resolve(dest, "cards")).length === 0) {
    console.error("No game images: docs/assets is missing and public/assets is empty (check .vercelignore).");
    process.exit(1);
  }
  console.log("No docs/assets here; keeping the existing public/assets.");
  process.exit(0);
}

// A Git LFS file that was never downloaded is a short text pointer, not an image: fail the build rather than ship broken pictures.
const sample = resolve(src, "cards", readdirSync(resolve(src, "cards")).find((f) => f.endsWith(".png")) ?? "");
if (existsSync(sample) && readFileSync(sample).subarray(0, 40).toString().startsWith("version https://git-lfs")) {
  console.error("docs/assets holds Git LFS pointers, not images: turn on Git LFS for the build (Vercel → Settings → Git).");
  process.exit(1);
}

mkdirSync(dest, { recursive: true });
// manifest is tiny — always refresh it.
cpSync(resolve(src, "manifest.json"), resolve(dest, "manifest.json"));
// PNG dirs are large — copy only if the target is missing/empty (idempotent, fast re-runs).
// Caveat: after ADDING new assets under docs/assets/tiles|cards, this skip means the mirror
// under public/assets won't pick them up — delete public/assets/tiles|cards first to refresh.
for (const dir of ["tiles", "cards", "tokens", "dead-ends"]) {
  const from = resolve(src, dir);
  const to = resolve(dest, dir);
  if (!existsSync(from)) continue;
  if (existsSync(to) && readdirSync(to).length > 0) continue;
  cpSync(from, to, { recursive: true });
}
console.log(`Synced assets → ${dest}`);
