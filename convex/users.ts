import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser, requireAdmin, requireUser } from "./lib/auth";

/**
 * Called by the client right after sign-in. Creates the profile on first login.
 * The role is decided here, on the server: only verified emails listed in the
 * ADMIN_EMAILS deployment variable become admin. Existing roles are never
 * changed by this function, and the client cannot send a role.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Unauthenticated");

    const name = (identity.name ?? identity.givenName ?? "Neighbor").trim().slice(0, 80);
    const email = (identity.email ?? "").trim().toLowerCase();

    const existing = await getCurrentUser(ctx);
    if (existing) {
      if (existing.name !== name || (email && existing.email !== email)) {
        await ctx.db.patch(existing._id, { name, email: email || existing.email });
      }
      return existing._id;
    }

    const admins = (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const isAdmin = email !== "" && identity.emailVerified === true && admins.includes(email);

    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: isAdmin ? "admin" : "user",
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});

/** Admin only. Returns names and flags, never email addresses. */
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user || user.role !== "admin") return [];
    const users = await ctx.db.query("users").take(500);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    requireAdmin(await requireUser(ctx));
    const target = await ctx.db.get(userId);
    if (!target) throw new ConvexError("User not found");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/**
 * Break-glass promotion, callable only from the CLI/dashboard (internal):
 *   npx convex run users:promoteByEmail '{"email":"you@example.com"}'
 */
export const promoteByEmail = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const users = await ctx.db.query("users").take(1000);
    const target = users.find((u) => u.email === email.trim().toLowerCase());
    if (!target) throw new ConvexError("No user with that email has signed in yet");
    await ctx.db.patch(target._id, { role: "admin" });
    return target._id;
  },
});
