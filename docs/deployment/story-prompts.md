# Copying story prompts from dev to production

The short-story prompts are data, not code: each edit in the admin **Stories** tab saves a new numbered version in the `storyPrompts`
table of whichever backend that admin panel talks to, and stories always use the **highest** version. A release (`pnpm release`)
deploys code only, so prompt changes made on the dev site stay on dev until they are copied.

## Copy

```bash
pnpm copy-story-prompts --dry-run   # shows what would be copied
pnpm copy-story-prompts
```

`scripts/copy-story-prompts.mjs`:

1. reads the prompt versions from dev and from production (`npx convex data storyPrompts`, with and without `--prod`);
2. picks every dev version **newer** than production's newest, keeping its version number, so "v4" means the same prompt on both;
3. strips the fields production must not take from dev (`_id`, `_creationTime`, and `createdBy`, which names a dev user);
4. appends them with `npx convex import --table storyPrompts --append --prod`, never changing rows already there;
5. checks production's newest version is now dev's newest.

Production's stories use the new prompt at once. Stories already written keep the prompt they were written with; the Stories tab can
rewrite older ones.

## The working rule

Change prompts **on dev**, try them there, then copy. If a prompt is edited directly on production, its version numbers move ahead of
dev's: the script then copies only dev versions numbered above production's newest, and says there is nothing to copy until dev
catches up. Make the same edit on dev as well, so the two stay in step.

Only the prompts are copied. The story spending settings (daily and monthly caps, paused) are set separately on each backend, in the
Stories tab.
