import { createAccount, getAuthSessionId, getAuthUserId, invalidateSessions, modifyAccountCredentials, retrieveAccount } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { action, internalMutation, internalQuery, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { hashToken } from "./inviteToken";
import { validatePassword } from "./passwords";
import { roleValidator } from "./schema";
import { tryRate } from "./rateLimits";

// The invited user's side: open the link, see who it is for, choose a password. Deliberately public (the person has no login yet);
// what protects it is the token, an unguessable UUID that is single-use, expires, and is stored only as a hash.

const BAD_LINK = "This link is invalid or has expired. Ask for a new one.";
const tooLong = (token: string) => token.length > 64;

/** Who a link is for, or null when it is unknown or has expired. */
export const check = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (tooLong(token)) return null;
    const hash = await hashToken(token);
    const invite = await ctx.db.query("invites").withIndex("by_tokenHash", (q) => q.eq("tokenHash", hash)).first();
    if (!invite || invite.expiresAt <= Date.now()) return null;
    return invite.resetUserId ? { username: invite.username, reset: true } : { username: invite.username };
  },
});

/** Use up the invite for this token, atomically, so a link works once. Null when unknown or expired. */
export const claim = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, { tokenHash }) => {
    const invite = await ctx.db.query("invites").withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash)).first();
    if (!invite || invite.expiresAt <= Date.now()) return null;
    await ctx.db.delete(invite._id);
    return { username: invite.username, roles: invite.roles, expiresAt: invite.expiresAt, createdAt: invite.createdAt, createdBy: invite.createdBy, resetUserId: invite.resetUserId };
  },
});

/** Put a claimed invite back (the account could not be created), so the link still works. */
export const restore = internalMutation({
  args: { tokenHash: v.string(), username: v.string(), roles: v.array(roleValidator), expiresAt: v.number(), createdAt: v.number(), createdBy: v.id("users"), resetUserId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    await ctx.db.insert("invites", args);
    return null;
  },
});

/** Set the password for an invited user: creates their login, with the roles they were invited with. They sign in afterwards.
 *  A reset link (made by an admin) instead replaces the password of an existing login and signs it out everywhere. */
export const redeem = action({
  args: { token: v.string(), password: v.string() },
  handler: async (ctx, { token, password }): Promise<{ username: string }> => {
    validatePassword(password); // before the link is used up, so a too-short password can be corrected
    if (tooLong(token)) throw new Error(BAD_LINK);
    const tokenHash = await hashToken(token);
    const invite = await ctx.runMutation(internal.invites.claim, { tokenHash });
    if (!invite) throw new Error(BAD_LINK);
    try {
      if (invite.resetUserId) {
        await modifyAccountCredentials(ctx, { provider: "password", account: { id: invite.username, secret: password } });
        await invalidateSessions(ctx, { userId: invite.resetUserId });
      } else {
        await createAccount(ctx, {
          provider: "password",
          account: { id: invite.username, secret: password },
          profile: { email: invite.username, roles: invite.roles },
        });
      }
    } catch (e) {
      await ctx.runMutation(internal.invites.restore, { tokenHash, ...invite });
      throw e;
    }
    return { username: invite.username };
  },
});

/** The signed-in user's login name, or null for an anonymous player (who has no password). */
export const whoami = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => (await ctx.db.get(userId))?.email ?? null,
});

/** Count one attempt against the per-user limit; throws once it is used up. */
export const countPasswordChange = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const rate = await tryRate(ctx, "passwordChange", userId);
    if (!rate.ok) throw new Error(rate.message);
    return null;
  },
});

/** Change your own password. Needs the current one (so a borrowed, signed-in browser cannot lock the owner out) and signs every
 *  other session of this login out. */
export const changePassword = action({
  args: { currentPassword: v.string(), newPassword: v.string() },
  handler: async (ctx, { currentPassword, newPassword }): Promise<null> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in first.");
    const username = await ctx.runQuery(internal.invites.whoami, { userId });
    if (!username) throw new Error("This account has no password to change.");
    validatePassword(newPassword);
    await ctx.runMutation(internal.invites.countPasswordChange, { userId });
    try {
      await retrieveAccount(ctx, { provider: "password", account: { id: username, secret: currentPassword } });
    } catch {
      throw new Error("The current password is not right.");
    }
    await modifyAccountCredentials(ctx, { provider: "password", account: { id: username, secret: newPassword } });
    const session = await getAuthSessionId(ctx);
    await invalidateSessions(ctx, { userId, except: session ? [session] : [] });
    return null;
  },
});
