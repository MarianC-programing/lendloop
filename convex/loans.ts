import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { daysBetween, getCurrentUser, isIsoDate, requireUser, utcToday } from "./lib/auth";
import { LIMITS } from "./lib/constants";

type LoanStatus = Doc<"loans">["status"];

async function notify(ctx: MutationCtx, loanId: Id<"loans">, status: LoanStatus) {
  await ctx.scheduler.runAfter(0, internal.automation.sendStatusNotification, {
    loanId,
    status,
    attempt: 1,
  });
}

/** Loan + the minimum the UI needs, + recent automation activity (bonus). */
async function hydrate(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, lender, borrower, events] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.lenderId),
    ctx.db.get(loan.borrowerId),
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(3),
  ]);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "(removed listing)",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < utcToday(),
    lenderName: lender?.name ?? "Unknown",
    borrowerName: borrower?.name ?? "Unknown",
    activity: events.map((e) => ({ kind: e.kind, outcome: e.outcome, at: e.at })),
  };
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);

    if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw new ConvexError("Invalid dates");
    if (startDate < utcToday()) throw new ConvexError("Start date cannot be in the past");
    if (endDate < startDate) throw new ConvexError("End date must be on or after the start date");
    if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
      throw new ConvexError(`Loans are limited to ${LIMITS.maxLoanDays} days`);
    }

    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found");
    if (tool.ownerId === user._id) throw new ConvexError("You cannot borrow your own tool");
    if (!tool.available) throw new ConvexError("This tool is not available right now");

    const existing = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .take(200);
    if (existing.some((l) => l.borrowerId === user._id && l.status === "requested")) {
      throw new ConvexError("You already have a pending request for this tool");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      lenderId: tool.ownerId,
      borrowerId: user._id,
      startDate,
      endDate,
      status: "requested",
    });
    await notify(ctx, loanId, "requested");
    return loanId;
  },
});

/** Only the lender (owner of the tool) can approve or decline. */
export const decide = mutation({
  args: { loanId: v.id("loans"), decision: v.union(v.literal("approved"), v.literal("declined")) },
  handler: async (ctx, { loanId, decision }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Loan not found");
    if (loan.lenderId !== user._id) throw new ConvexError("Forbidden");
    if (loan.status !== "requested") throw new ConvexError("This request was already handled");

    if (decision === "declined") {
      await ctx.db.patch(loanId, { status: "declined" });
      await notify(ctx, loanId, "declined");
      return;
    }

    const tool = await ctx.db.get(loan.toolId);
    if (!tool) throw new ConvexError("Tool no longer exists");
    if (!tool.available) throw new ConvexError("This tool is already on loan");

    await ctx.db.patch(loanId, { status: "approved" });
    await ctx.db.patch(tool._id, { available: false });
    await notify(ctx, loanId, "approved");

    // The tool is now out: auto-decline the other pending requests for it.
    const others = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
      .take(200);
    for (const other of others) {
      if (other._id !== loanId && other.status === "requested") {
        await ctx.db.patch(other._id, { status: "declined" });
        await notify(ctx, other._id, "declined");
      }
    }
  },
});

/** Only the lender can confirm the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Loan not found");
    if (loan.lenderId !== user._id) throw new ConvexError("Forbidden");
    if (loan.status !== "approved") throw new ConvexError("Only an active loan can be marked returned");

    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    const tool = await ctx.db.get(loan.toolId);
    if (tool) await ctx.db.patch(tool._id, { available: true });
    await notify(ctx, loanId, "returned");
  },
});

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => hydrate(ctx, l)));
  },
});

export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => hydrate(ctx, l)));
  },
});

/** Admin only: every loan in the system. */
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user || user.role !== "admin") return [];
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(loans.map((l) => hydrate(ctx, l)));
  },
});
