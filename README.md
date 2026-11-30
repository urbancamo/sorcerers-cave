# sorcerers-cave

Online Re-Imagining of the classic Sorcerer's Cave board game.

Available to play [here](https://sorcerers-cave.vercel.app). New to the game? Press the **How to Play**
button on the title screen, or the **?** icon in the title bar while playing — the manual is built into the game
as contextual help (source: [`apps/web/src/manual/`](apps/web/src/manual)).

![Exploring the cave in 3D](apps/web/public/manual/shot-cave.png)
*The cave is built one card at a time as you explore; glowing markers show where you may go.*

![Building your party](apps/web/public/manual/shot-party.png)
*Spend a 6-point budget recruiting your expedition before you descend.*

A pnpm + Turborepo monorepo:

- `packages/engine` — pure, deterministic TypeScript game rules (no I/O).
- `packages/assets` — typed contract for the extracted card/tile/token art.
- `apps/web` — React 19 + Vite SPA with a co-located Convex backend (server-authoritative game state, anonymous auth).

## Develop

```bash
pnpm install
# Terminal 1 — Convex backend (keeps functions + local deployment in sync):
pnpm --filter web convex
# Terminal 2 — web app:
pnpm --filter web dev      # http://localhost:5173
```

Run the test suites:

```bash
pnpm test                  # all packages via turbo
pnpm --filter web exec vitest run   # web: ui (jsdom) + convex (edge-runtime) projects
```

## Deployment (Vercel + Convex)

Two environments, each a Vercel environment paired with its own Convex deployment
(details and the setup checklist: [`docs/deployment/split-dev-and-production.md`](docs/deployment/split-dev-and-production.md)):

- **Production:** branch `main`, deployed by hand with `vercel --prod` to https://sorcerers-cave.vercel.app, backed by the
  Convex **prod** deployment.
- **Dev:** branch `dev`, deployed automatically on every push (Vercel Preview, scoped to `dev`), backed by the Convex **dev**
  deployment, which local development (`npx convex dev`) also uses.

The Vercel project `sorcerers-cave` builds from the repo root (needed for pnpm `workspace:*`) with the root `vercel.json`: its
build runs `npx convex deploy`, which deploys to the Convex deployment named by that environment's `CONVEX_DEPLOY_KEY` and injects
its URL into the front end as `VITE_CONVEX_URL`. Only the `dev` branch deploys from Git (`git.deploymentEnabled`).
