import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { asUser } from "./game.test";
import { hashToken } from "./inviteToken";
import type { Id } from "./_generated/dataModel";

const modules = import.meta.glob("./**/*.*s");

async function invited(t: ReturnType<typeof convexTest>, username = "newbie@example.com", roles: ("USER" | "ANALYTICS" | "TEST")[] = ["ANALYTICS", "TEST"]) {
  const { as } = await asUser(t, ["USER"]);
  return (await as.mutation(api.adminUsers.create, { username, roles })).token;
}

describe("check", () => {
  test("names who the link is for, with no sign-in", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.invites.check, { token: await invited(t) })).toEqual({ username: "newbie@example.com" });
  });
  test("an unknown, expired or absurd token gives null", async () => {
    const t = convexTest(schema, modules);
    const token = await invited(t);
    expect(await t.query(api.invites.check, { token: "00000000-0000-4000-8000-000000000000" })).toBeNull();
    expect(await t.query(api.invites.check, { token: "x".repeat(500) })).toBeNull();
    await t.run(async (ctx) => { const i = await ctx.db.query("invites").first(); await ctx.db.patch(i!._id, { expiresAt: Date.now() - 1 }); });
    expect(await t.query(api.invites.check, { token })).toBeNull();
  });
});

describe("redeem", () => {
  test("creates the login with the invited roles, uses up the link, and signs nobody in", async () => {
    const t = convexTest(schema, modules);
    const token = await invited(t);
    expect(await t.action(api.invites.redeem, { token, password: "a-long-password" })).toEqual({ username: "newbie@example.com" });
    const made = await t.run(async (ctx) => ({
      user: await ctx.db.query("users").withIndex("email", (q) => q.eq("email", "newbie@example.com")).first(),
      accounts: await ctx.db.query("authAccounts").collect(),
      invites: await ctx.db.query("invites").collect(),
      sessions: await ctx.db.query("authSessions").collect(),
    }));
    expect(made.user?.roles).toEqual(["ANALYTICS", "TEST"]);
    expect(made.accounts).toHaveLength(1);
    expect(made.accounts[0]).toMatchObject({ provider: "password", providerAccountId: "newbie@example.com", userId: made.user!._id });
    expect(made.accounts[0]!.secret).not.toContain("a-long-password"); // hashed
    expect(made.invites).toEqual([]);
    expect(made.sessions).toEqual([]);
    await expect(t.action(api.invites.redeem, { token, password: "another-password" })).rejects.toThrow("invalid or has expired");
  });

  test("a too-short password is refused and the link still works", async () => {
    const t = convexTest(schema, modules);
    const token = await invited(t);
    await expect(t.action(api.invites.redeem, { token, password: "short" })).rejects.toThrow("at least 10");
    expect(await t.query(api.invites.check, { token })).toEqual({ username: "newbie@example.com" });
  });

  test("an unknown or expired link is refused", async () => {
    const t = convexTest(schema, modules);
    await expect(t.action(api.invites.redeem, { token: "00000000-0000-4000-8000-000000000000", password: "a-long-password" })).rejects.toThrow("invalid or has expired");
    const token = await invited(t);
    await t.run(async (ctx) => { const i = await ctx.db.query("invites").first(); await ctx.db.patch(i!._id, { expiresAt: Date.now() - 1 }); });
    await expect(t.action(api.invites.redeem, { token, password: "a-long-password" })).rejects.toThrow("invalid or has expired");
    expect(await t.run((ctx) => ctx.db.query("users").withIndex("email", (q) => q.eq("email", "newbie@example.com")).first())).toBeNull();
  });

  test("the token is not what is stored: hashing is one-way and exact", async () => {
    expect(await hashToken("a")).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashToken("a")).not.toBe(await hashToken("b"));
  });
});

// A login that already exists, made the way a real one is (invite, then redeem).
async function login(t: ReturnType<typeof convexTest>, username = "pat@example.com", roles: ("USER" | "ANALYTICS" | "TEST")[] = ["TEST"]) {
  await t.action(api.invites.redeem, { token: await invited(t, username, roles), password: "first-password" });
  return t.run(async (ctx) => (await ctx.db.query("users").withIndex("email", (q) => q.eq("email", username)).first())!);
}
const secretOf = (t: ReturnType<typeof convexTest>, username: string) =>
  t.run(async (ctx) => (await ctx.db.query("authAccounts").filter((q) => q.eq(q.field("providerAccountId"), username)).first())!.secret);
const addSession = (t: ReturnType<typeof convexTest>, userId: Id<"users">) =>
  t.run((ctx) => ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + 1e9 }));

describe("password reset link (admin)", () => {
  test("an admin issues a link; using it replaces the password, keeps the roles and signs the user out everywhere", async () => {
    const t = convexTest(schema, modules);
    const pat = await login(t, "pat@example.com", ["TEST", "ANALYTICS"]);
    await addSession(t, pat._id);
    const before = await secretOf(t, "pat@example.com");
    const { as } = await asUser(t, ["USER"]);
    const { token } = await as.mutation(api.adminUsers.resetPassword, { userId: pat._id });
    expect(await secretOf(t, "pat@example.com")).toBe(before); // issuing the link changes nothing yet
    expect(await t.query(api.invites.check, { token })).toEqual({ username: "pat@example.com", reset: true });

    expect(await t.action(api.invites.redeem, { token, password: "second-password" })).toEqual({ username: "pat@example.com" });
    expect(await secretOf(t, "pat@example.com")).not.toBe(before);
    const after = await t.run(async (ctx) => ({
      users: await ctx.db.query("users").withIndex("email", (q) => q.eq("email", "pat@example.com")).collect(),
      accounts: await ctx.db.query("authAccounts").filter((q) => q.eq(q.field("providerAccountId"), "pat@example.com")).collect(),
      sessions: await ctx.db.query("authSessions").withIndex("userId", (q) => q.eq("userId", pat._id)).collect(),
    }));
    expect(after.users).toHaveLength(1);
    expect(after.users[0]!.roles).toEqual(["ANALYTICS", "TEST"]);
    expect(after.accounts).toHaveLength(1);
    expect(after.sessions).toEqual([]);
    await expect(t.action(api.invites.redeem, { token, password: "third-password" })).rejects.toThrow("invalid or has expired");
  });

  test("a too-short password is refused and the reset link still works", async () => {
    const t = convexTest(schema, modules);
    const pat = await login(t);
    const { as } = await asUser(t, ["USER"]);
    const { token } = await as.mutation(api.adminUsers.resetPassword, { userId: pat._id });
    await expect(t.action(api.invites.redeem, { token, password: "short" })).rejects.toThrow("at least 10");
    expect(await t.query(api.invites.check, { token })).toEqual({ username: "pat@example.com", reset: true });
  });

  test("a new link replaces the earlier one, and the pending list marks it as a reset", async () => {
    const t = convexTest(schema, modules);
    const pat = await login(t);
    const { as } = await asUser(t, ["USER"]);
    const first = await as.mutation(api.adminUsers.resetPassword, { userId: pat._id });
    const second = await as.mutation(api.adminUsers.resetPassword, { userId: pat._id });
    expect(await t.query(api.invites.check, { token: first.token })).toBeNull();
    expect(await t.query(api.invites.check, { token: second.token })).not.toBeNull();
    const { pending } = await as.query(api.adminUsers.list, {});
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ username: "pat@example.com", reset: true });
  });

  test("only a USER admin may issue one, and only a SYSTEM user for a SYSTEM login", async () => {
    const t = convexTest(schema, modules);
    const pat = await login(t);
    const boss = await login(t, "boss@example.com", ["USER"]);
    await t.run((ctx) => ctx.db.patch(boss._id, { roles: ["SYSTEM"] }));
    const { as: tester } = await asUser(t, ["TEST"]);
    await expect(tester.mutation(api.adminUsers.resetPassword, { userId: pat._id })).rejects.toThrow();
    await expect(t.mutation(api.adminUsers.resetPassword, { userId: pat._id })).rejects.toThrow();
    const { as: admin } = await asUser(t, ["USER"]);
    await expect(admin.mutation(api.adminUsers.resetPassword, { userId: boss._id })).rejects.toThrow("SYSTEM");
    const { as: system } = await asUser(t, ["SYSTEM"]);
    await expect(system.mutation(api.adminUsers.resetPassword, { userId: boss._id })).resolves.toHaveProperty("token");
  });

  test("it cannot be issued for an anonymous player", async () => {
    const t = convexTest(schema, modules);
    const { userId } = await asUser(t);
    const { as } = await asUser(t, ["USER"]);
    await expect(as.mutation(api.adminUsers.resetPassword, { userId })).rejects.toThrow("No such user");
  });

  test("deleting the login removes its pending reset link", async () => {
    const t = convexTest(schema, modules);
    const pat = await login(t);
    const { as } = await asUser(t, ["USER"]);
    const { token } = await as.mutation(api.adminUsers.resetPassword, { userId: pat._id });
    await as.mutation(api.adminUsers.remove, { userId: pat._id });
    expect(await t.query(api.invites.check, { token })).toBeNull();
  });
});

describe("changePassword (own)", () => {
  async function signedIn(t: ReturnType<typeof convexTest>) {
    const pat = await login(t);
    const current = await addSession(t, pat._id);
    const other = await addSession(t, pat._id);
    return { pat, current, other, as: t.withIdentity({ subject: `${pat._id}|${current}` }) };
  }

  test("changes the password, keeps this session and signs the others out", async () => {
    const t = convexTest(schema, modules);
    const { pat, current, as } = await signedIn(t);
    const before = await secretOf(t, "pat@example.com");
    await as.action(api.invites.changePassword, { currentPassword: "first-password", newPassword: "brand-new-password" });
    expect(await secretOf(t, "pat@example.com")).not.toBe(before);
    const sessions = await t.run((ctx) => ctx.db.query("authSessions").withIndex("userId", (q) => q.eq("userId", pat._id)).collect());
    expect(sessions.map((s) => s._id)).toEqual([current]);
    // the new password is now the current one
    await as.action(api.invites.changePassword, { currentPassword: "brand-new-password", newPassword: "yet-another-password" });
  });

  test("a wrong current password changes nothing", async () => {
    const t = convexTest(schema, modules);
    const { as } = await signedIn(t);
    const before = await secretOf(t, "pat@example.com");
    await expect(as.action(api.invites.changePassword, { currentPassword: "not-the-password", newPassword: "brand-new-password" })).rejects.toThrow("current password is not right");
    expect(await secretOf(t, "pat@example.com")).toBe(before);
  });

  test("a too-short new password is refused", async () => {
    const t = convexTest(schema, modules);
    const { as } = await signedIn(t);
    await expect(as.action(api.invites.changePassword, { currentPassword: "first-password", newPassword: "short" })).rejects.toThrow("at least 10");
  });

  test("it needs a sign-in, and an anonymous player has no password", async () => {
    const t = convexTest(schema, modules);
    await expect(t.action(api.invites.changePassword, { currentPassword: "x", newPassword: "brand-new-password" })).rejects.toThrow("Sign in");
    const { as } = await asUser(t);
    await expect(as.action(api.invites.changePassword, { currentPassword: "x", newPassword: "brand-new-password" })).rejects.toThrow("no password");
  });

  test("guessing is rate-limited", async () => {
    const t = convexTest(schema, modules);
    const { as } = await signedIn(t);
    for (let i = 0; i < 10; i++) await expect(as.action(api.invites.changePassword, { currentPassword: "wrong-guess", newPassword: "brand-new-password" })).rejects.toThrow("not right");
    await expect(as.action(api.invites.changePassword, { currentPassword: "first-password", newPassword: "brand-new-password" })).rejects.not.toThrow("not right");
  });
});
