# Environments: production and dev

Status: **in place since 2026-11-30**, when v0.9.0 moved the live site onto the production backend. The setup checklist is kept
below for reference.

## The two environments

| | Production | Dev |
|---|---|---|
| Git branch | `main` | `dev` |
| Deployed by | hand: `vercel --prod` | automatically, on every push to `dev` |
| Vercel | Production environment, https://sorcerers-cave.vercel.app | Preview environment, scoped to the `dev` branch |
| Convex | **prod** deployment `greedy-cheetah-758` | **dev** deployment `animated-ptarmigan-315` |
| Data | started clean (2026-11-29) | everything from before the split: test games, scores, story prompts |
| Used by | players | the dev site, and local dev (`npx convex dev`, `.env.local`) |

The Vercel project is `sorcerers-cave` (root directory = repo root). The old `web` project was deleted.

### How a build picks its backend

The root `vercel.json` build command runs `npx convex deploy`, which deploys the functions to whichever Convex deployment its
`CONVEX_DEPLOY_KEY` names and passes that deployment's URL to the front-end build as `VITE_CONVEX_URL`. So each Vercel environment
gets its backend from its own key:

- **Production:** a Convex **prod** deploy key.
- **Preview, branch `dev` only:** a Convex **dev** deploy key for `animated-ptarmigan-315`.

The Convex CLI refuses a prod key in a non-production build, so the dev site cannot deploy to production by mistake.

`vercel.json`'s `git.deploymentEnabled` (`"**": false, "dev": true`) means only pushes to `dev` deploy. Pushes to `main` and feature
branches do not, so production still changes only with `vercel --prod`.

## Production settings (Convex `--prod`)

| Variable | Value |
|---|---|
| `JWT_PRIVATE_KEY`, `JWKS` | production's own RS256 pair, separate from dev's (checked 2026-11-29: the pair matches) |
| `SITE_URL` | `https://sorcerers-cave.vercel.app` |
| `FORCED_REDRAW_ENABLED`, `REVISED_COMBAT_ENABLED`, `SORCERER_TELEPORT_ENABLED`, `TRAP_RULES_ENABLED` | `1`, as on dev |
| `GITHUB_ISSUES_TOKEN` | the same token as dev (bug reports file GitHub issues) |
| `ANTHROPIC_API_KEY` | its own key: the name check and the short stories |

Settings kept in the database start at their defaults on production: the admin System tab's Multiplayer switch (off), the story
spending caps, and the story prompt (the built-in default until dev's versions are copied: see [`story-prompts.md`](story-prompts.md)).

## Setup checklist (done 2026-11-30)

1. **GitHub access for Vercel.** `vercel git connect` failed: install the Vercel GitHub app on the `urbancamo` account (or give it this
   repo), then run `vercel git connect` from the repo root.
2. **Deploy keys.** In the Convex dashboard generate a deploy key for the **prod** deployment and one for the **dev** deployment
   (Deployment settings → Deploy keys). Then, from the repo root:
   ```bash
   vercel env rm CONVEX_DEPLOY_KEY production       # the old key, which points at dev
   vercel env add CONVEX_DEPLOY_KEY production      # paste the prod key
   vercel env add CONVEX_DEPLOY_KEY preview dev     # paste the dev key, for the dev branch only
   ```
3. **`ANTHROPIC_API_KEY` on production:** `cd apps/web && npx convex env set ANTHROPIC_API_KEY --prod -- '<key>'`.
4. **An administrator on production:**
   `npx convex run admin:seedUser '{"username":"<name>","password":"<password>","roles":["SYSTEM"]}' --prod`
   (the password lands in your shell history; change it after signing in).
5. **Cut over:** merge `dev` into `main`, then `pnpm release 0.9.0` (the first tagged release; see [`releasing.md`](releasing.md)), instead of a bare `vercel --prod`. Every player starts afresh: no old scores, saved games or sign-ins. Check that the live bundle names
   the prod deployment:
   ```bash
   curl -s https://sorcerers-cave.vercel.app/ | grep -o 'assets/[^"]*\.js' | head -1
   curl -s https://sorcerers-cave.vercel.app/<that file> | grep -o 'https://[a-z0-9-]*\.[a-z0-9-]*\.convex\.cloud' | sort -u
   ```
   Then sign in at `/login`, set the Multiplayer switch as you want it, and play a game to the end.
6. **The dev site:** push to `dev` and check the deployment builds. Optionally give it a stable address (Vercel → Domains → assign a
   domain to the `dev` branch); otherwise use Vercel's branch address, `sorcerers-cave-git-dev-agilemindswork.vercel.app`. Vercel's
   Deployment Protection asks for a Vercel login on Preview addresses by default, so testers without a Vercel account cannot open it
   unless that is changed.

Rollback, if the cut-over goes wrong: put the old dev key back on Production and run `vercel --prod`. Dev still holds all the old data.

## Working in the new setup

| I want to... | Do this |
|---|---|
| try a change locally | `npx convex dev` and the local front end (dev backend) |
| put a change on the dev site | merge it into `dev` and push |
| release | merge `dev` into `main`, then `pnpm release minor` (or `patch`): see [`releasing.md`](releasing.md) |
| change a production setting | `npx convex env set NAME value --prod` |
| look at production data | `npx convex data <table> --prod` |

`npx convex dev` and a push to `dev` both deploy to the dev backend, so whichever ran last is what the dev site runs.

Production only changes on release, and the backend deploys a moment before the new front end goes live, so a schema or function
change must work with the front end that is live meanwhile: add optional fields and new functions first, remove old ones in a later
release.
