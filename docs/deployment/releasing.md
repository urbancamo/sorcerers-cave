# Releasing to production

Production releases are numbered with semantic versions, `v0.x.y` during the beta (`v1.0.0` is the public launch). The first
release, at the switch to the production backend, is `v0.9.0` (`pnpm release 0.9.0`). Each release is a
Git tag and a GitHub Release, and the game shows its version.

## Release

```bash
git checkout main && git merge dev && git push   # bring in what has been tried on the dev site
pnpm release minor                               # or: patch, or an exact version such as 0.1.0
```

`pnpm release` (`scripts/release.mjs`):

1. refuses to run unless you are on `main`, with no uncommitted changes, and `main` matches GitHub;
2. sets the version in `apps/web/package.json`, commits it as `release: vX.Y.Z` and tags it `vX.Y.Z` (locally only);
3. runs `vercel --prod`, which deploys the backend to Convex prod and the site to production;
4. if the deploy fails, removes the commit and the tag again, so production and GitHub are unchanged;
5. if it succeeds, pushes `main` and the tag together and creates the GitHub Release, with notes generated from the commits and
   pull requests since the previous tag.

Add `--dry-run` to see which version it would release without changing anything. It needs the Vercel CLI and `gh`, signed in to an
account that can push to the repo.

Afterwards merge `main` back into `dev` (`git checkout dev && git merge main && git push`), so the dev site carries the new version.

Which bump: **minor** for new features or rule changes, **patch** for fixes only.

## Where the version shows

- **In the game:** Settings → Version, for example `v0.9.0 (3f2a9c1)`. Off the live site the environment is added: `· dev` on the dev
  site, `· local` on a local build.
- **In bug reports:** the GitHub issue's Context table has Version, Environment and Build rows, and the issue is labelled
  `env:production`, `env:dev` or `env:local`.

Builds between releases (the dev site, local) show the last released version with their own commit, so the commit tells them apart.
The version comes from `apps/web/package.json`; `vite.config.ts` bakes it, the commit and the environment into the build
(`src/appVersion.ts`).

## Rolling back

Check out the previous tag and deploy it by hand, without tagging a new release:

```bash
git checkout v0.9.0
vercel --prod --build-env BUILD_SHA=$(git rev-parse HEAD)
git checkout main
```

A rollback redeploys the backend too, so it only works if that release's functions still suit the data written since.
