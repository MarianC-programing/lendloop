import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { utcToday, daysBetween } from "./lib/auth";
import { hmacHex } from "./lib/hmac";

const MAX_ATTEMPTS = 5;
// Delay before attempt 2, 3, 4, 5 (30s, 2m, 10m, 1h).
const BACKOFF_MS = [30_000, 120_000, 600_000, 3_600_000];

const loanStatus = v.union(
  v.literal("requested"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
);

/**
 * Builds the webhook payload with ONLY what the notification needs:
 * who to notify, which tool, the status and the dates. No ids of other users,
 * no addresses, nothing about the counterpart besides what the message needs.
 */
export const buildNotification = internalQuery({
  args: { loanId: v.id("loans"), status: loanStatus },
  handler: async (ctx, { loanId, status }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);
    // New requests go to the lender; every other status goes to the borrower.
    const recipient = await ctx.db.get(status === "requested" ? loan.lenderId : loan.borrowerId);
    if (!recipient || !recipient.email) return null;
    return {
      eventId: `notify:${loanId}:${status}`,
      event: `loan.${status}`,
      loan: {
        toolName: tool?.name ?? "a listing that was removed",
        status,
        startDate: loan.startDate,
        endDate: loan.endDate,
      },
      recipient: { name: recipient.name, email: recipient.email },
    };
  },
});

/**
 * Idempotent audit record. Same idempotencyKey => same row, so retries from
 * Convex or n8n never create duplicates. A "sent" row is never downgraded.
 */
export const recordEvent = internalMutation({
  args: {
    loanId: v.optional(v.id("loans")),
    kind: v.union(
      v.literal("status_notification"),
      v.literal("overdue_reminder"),
      v.literal("failure"),
    ),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    idempotencyKey: v.string(),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const detail = args.detail?.slice(0, 300);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) {
      if (existing.outcome === "sent") return { duplicate: true };
      await ctx.db.patch(existing._id, { outcome: args.outcome, detail, at: Date.now() });
      return { duplicate: false };
    }
    await ctx.db.insert("automationEvents", { ...args, detail, at: Date.now() });
    return { duplicate: false };
  },
});

/** Convex -> n8n. Signed (HMAC-SHA256 over "<timestamp>.<body>"), with retries. */
export const sendStatusNotification = internalAction({
  args: { loanId: v.id("loans"), status: loanStatus, attempt: v.number() },
  handler: async (ctx, { loanId, status, attempt }): Promise<void> => {
    const payload = await ctx.runQuery(internal.automation.buildNotification, { loanId, status });
    if (!payload) return;

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_TO_N8N_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.automation.recordEvent, {
        loanId,
        kind: "status_notification",
        outcome: "failed",
        idempotencyKey: payload.eventId,
        detail: "n8n integration is not configured",
      });
      return;
    }

    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const signature = await hmacHex(secret, `${timestamp}.${body}`);

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": `sha256=${signature}`,
          "x-lendloop-event-id": payload.eventId,
        },
        body,
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (!res.ok) throw new Error(`n8n responded with HTTP ${res.status}`);

      await ctx.runMutation(internal.automation.recordEvent, {
        loanId,
        kind: "status_notification",
        outcome: "sent",
        idempotencyKey: payload.eventId,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown error";
      if (attempt < MAX_ATTEMPTS) {
        await ctx.scheduler.runAfter(
          BACKOFF_MS[attempt - 1],
          internal.automation.sendStatusNotification,
          { loanId, status, attempt: attempt + 1 },
        );
      } else {
        await ctx.runMutation(internal.automation.recordEvent, {
          loanId,
          kind: "status_notification",
          outcome: "failed",
          idempotencyKey: payload.eventId,
          detail: `gave up after ${attempt} attempts: ${message}`,
        });
      }
    }
  },
});

/** n8n pulls this (signed GET). Only borrower name/email + what the reminder needs. */
export const listOverdue = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = utcToday();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(200);
    const out = [];
    for (const loan of loans) {
      const [tool, borrower, reminded] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_key", (q) => q.eq("idempotencyKey", `overdue:${loan._id}:${today}`))
          .unique(),
      ]);
      if (!borrower?.email) continue;
      out.push({
        loanId: loan._id,
        toolName: tool?.name ?? "a removed listing",
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
        borrower: { name: borrower.name, email: borrower.email },
        alreadyRemindedToday: reminded?.outcome === "sent",
      });
    }
    return { date: today, loans: out };
  },
});

/** Write-back from n8n. Key is derived here (loan + day), so retries are no-ops. */
export const recordReminderResult = internalMutation({
  args: {
    loanId: v.string(),
    date: v.string(),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId) return { ok: false as const, error: "unknown loan" };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) return { ok: false as const, error: "bad date" };

    const idempotencyKey = `overdue:${loanId}:${args.date}`;
    const detail = args.detail?.slice(0, 300);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
      .unique();
    if (existing) {
      if (existing.outcome === "sent") return { ok: true as const, duplicate: true };
      await ctx.db.patch(existing._id, { outcome: args.outcome, detail, at: Date.now() });
      return { ok: true as const, duplicate: false };
    }
    await ctx.db.insert("automationEvents", {
      loanId,
      kind: "overdue_reminder",
      outcome: args.outcome,
      idempotencyKey,
      detail,
      at: Date.now(),
    });
    return { ok: true as const, duplicate: false };
  },
});
