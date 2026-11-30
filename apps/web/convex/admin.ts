import { createAccount, modifyAccountCredentials } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { normalizeUsername } from "./auth";
import { deleteLogin } from "./adminUsers";
import { validateUsername } from "./passwords";
import { roleValidator } from "./schema";

/**
 * Create (or re-confirm) an admin account. Run from the CLI only, e.g.
 *   npx convex run admin:seedUser '{"username":"mark@example.com","password":"…","roles":["SYSTEM"]}'   (add --prod)
 * Internal, so no client can call it: public sign-up is closed (auth.ts), and this is the only path that
 * writes `users.roles`. Idempotent: an existing account with the same password is returned unchanged.
 */
export const seedUser = internalAction({
  args: { username: v.string(), password: v.string(), roles: v.array(roleValidator) },
  handler: async (ctx, { username, password, roles }) => {
    const name = validateUsername(username);
    const { user } = await createAccount(ctx, {
      provider: "password",
      account: { id: name, secret: password },
      profile: { email: name, roles },
    });
    // createAccount keeps the existing profile on a repeat run, so set the roles explicitly.
    await ctx.runMutation(internal.admin.setRoles, { userId: user._id, roles });
    return { userId: user._id, username: name, roles };
  },
});

export const setRoles = internalMutation({
  args: { userId: v.id("users"), roles: v.array(roleValidator) },
  handler: async (ctx, { userId, roles }) => {
    await ctx.db.patch(userId, { roles: [...new Set(roles)] });
  },
});

/** Change an admin's password from the CLI (there is no in-app password change). */
export const setPassword = internalAction({
  args: { username: v.string(), password: v.string() },
  handler: async (ctx, { username, password }) => {
    await modifyAccountCredentials(ctx, {
      provider: "password",
      account: { id: normalizeUsername(username), secret: password },
    });
    return null;
  },
});

/**
 * Delete an admin login from the CLI, by username, and cancel any invite still waiting under that name, e.g.
 *   npx convex run admin:deleteUser '{"username":"tess@example.com"}'   (add --prod)
 * The same removal as the Users tab's Delete (their games and statistics are kept), but with none of its guards: whoever can run
 * internal functions on the deployment already administers it. Use it for the last SYSTEM user, or when the panel cannot be reached.
 */
export const deleteUser = internalMutation({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const name = normalizeUsername(username);
    const user = await ctx.db.query("users").withIndex("email", (q) => q.eq("email", name)).unique();
    // The sign-in account is found by username too: it can outlive its user row (an orphan), and then still blocks seedUser.
    const account = await ctx.db.query("authAccounts").withIndex("providerAndAccountId", (q) => q.eq("provider", "password").eq("providerAccountId", name)).unique();
    const invites = await ctx.db.query("invites").withIndex("by_username", (q) => q.eq("username", name)).collect();
    if (!user && !account && invites.length === 0) throw new Error(`No login or invite named "${name}".`);
    const ids = new Set([user?._id, account?.userId].filter((id) => id !== undefined));
    for (const id of ids) await deleteLogin(ctx, id);
    for (const i of invites) await ctx.db.delete(i._id);
    return { username: name, deletedLogin: ids.size > 0, orphan: !user && !!account, roles: user?.roles ?? [], cancelledInvites: invites.length };
  },
});

/**
 * Change an admin's username (their sign-in name), keeping their password, roles and sessions, e.g.
 *   npx convex run admin:renameUser '{"from":"mark","to":"mark@example.com"}'   (add --prod)
 * Moves the short names from before email-address usernames. The new name must be an email address not already in use.
 */
export const renameUser = internalMutation({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, { from, to }) => {
    const old = normalizeUsername(from);
    const name = validateUsername(to);
    const byName = (n: string) => ctx.db.query("authAccounts").withIndex("providerAndAccountId", (q) => q.eq("provider", "password").eq("providerAccountId", n)).unique();
    const account = await byName(old);
    if (!account) throw new Error(`No login named "${old}".`);
    if (name !== old && (await byName(name))) throw new Error(`"${name}" is already someone's username.`);
    if (await ctx.db.query("invites").withIndex("by_username", (q) => q.eq("username", name)).first()) throw new Error(`An invite is waiting for "${name}".`);
    const user = await ctx.db.get(account.userId);
    if (!user) throw new Error(`The login "${old}" has no user record; delete it with admin:deleteUser and seed it again.`);
    await ctx.db.patch(account._id, { providerAccountId: name });
    await ctx.db.patch(user._id, { email: name });
    return { from: old, to: name, roles: user.roles ?? [] };
  },
});
