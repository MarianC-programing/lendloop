import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { getCurrentUser, requireUser } from "./lib/auth";
import { CATEGORIES, CONDITIONS, LIMITS } from "./lib/constants";

const toolInput = {
  name: v.string(),
  category: v.string(),
  condition: v.string(),
  description: v.string(),
};

function clean(input: { name: string; category: string; condition: string; description: string }) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > LIMITS.name) {
    throw new ConvexError(`Name must be 2-${LIMITS.name} characters`);
  }
  if (description.length > LIMITS.description) {
    throw new ConvexError(`Description must be at most ${LIMITS.description} characters`);
  }
  if (!(CATEGORIES as readonly string[]).includes(input.category)) {
    throw new ConvexError("Invalid category");
  }
  if (!(CONDITIONS as readonly string[]).includes(input.condition)) {
    throw new ConvexError("Invalid condition");
  }
  return { name, description, category: input.category, condition: input.condition };
}

/**
 * Public, unauthenticated. Data minimization: ONLY name and category of
 * available tools. No ids, no owner information.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(200);
    return tools.filter((t) => t.available).map((t) => ({ name: t.name, category: t.category }));
  },
});

/** Signed-in users: all tools with availability, optionally filtered by category. */
export const listAll = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, { category }) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const tools: Doc<"tools">[] = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .take(200)
      : await ctx.db.query("tools").order("desc").take(200);
    return await Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          available: t.available,
          ownerName: owner?.name ?? "Unknown",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === user._id,
        };
      }),
    );
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    return await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(200);
  },
});

export const create = mutation({
  args: toolInput,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", { ...clean(args), ownerId: user._id, available: true });
  },
});

/** Only the owner may edit a listing (admins can remove, not rewrite). */
export const update = mutation({
  args: { toolId: v.id("tools"), ...toolInput },
  handler: async (ctx, { toolId, ...input }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found");
    if (tool.ownerId !== user._id) throw new ConvexError("Forbidden");
    await ctx.db.patch(toolId, clean(input));
  },
});

/** Owner or admin. Refuses while the tool is out on an approved loan. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found");
    if (tool.ownerId !== user._id && user.role !== "admin") throw new ConvexError("Forbidden");

    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .take(200);
    if (loans.some((l) => l.status === "approved")) {
      throw new ConvexError("This tool is currently on loan. Mark it returned first.");
    }
    for (const loan of loans) {
      if (loan.status === "requested") {
        await ctx.db.patch(loan._id, { status: "declined" });
        await ctx.scheduler.runAfter(0, internal.automation.sendStatusNotification, {
          loanId: loan._id,
          status: "declined",
          attempt: 1,
        });
      }
    }
    await ctx.db.delete(toolId);
  },
});
