# Deployment

| Document | What it covers |
|---|---|
| [`split-dev-and-production.md`](split-dev-and-production.md) | The production and dev environments: which branch, Vercel environment and Convex deployment each uses, their settings, and how a build picks its backend. |
| [`releasing.md`](releasing.md) | Releasing to production with `pnpm release`, version numbers, where the version shows, and rolling back. |
| [`story-prompts.md`](story-prompts.md) | Copying the short-story prompts from dev to production with `pnpm copy-story-prompts`. |

In short: work on a branch, merge into `dev` to try it on the dev site, merge `dev` into `main`, then `pnpm release minor` (or `patch`).
