import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

// The release version (package.json, set by `pnpm release`), the commit and the environment: shown in Settings and sent with bug
// reports, so an issue can be matched to the code that produced it and to where it ran.
const appVersion: string = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;

function buildId(): string {
  const sha = process.env.BUILD_SHA || process.env.VERCEL_GIT_COMMIT_SHA; // BUILD_SHA: passed by the release script, whose upload has no .git
  if (sha) return sha.slice(0, 7);
  try { return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "dev"; }
}

/** Vercel Production is the live site, Vercel Preview is the dev site (only the `dev` branch deploys), anything else is a local build. */
function appEnv(): "production" | "dev" | "local" {
  return process.env.VERCEL_ENV === "production" ? "production" : process.env.VERCEL_ENV === "preview" ? "dev" : "local";
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    "import.meta.env.VITE_BUILD_ID": JSON.stringify(buildId()),
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(appVersion),
    "import.meta.env.VITE_APP_ENV": JSON.stringify(appEnv()),
  },
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        caveTest: "cave-test.html",
      },
    },
  },
});
