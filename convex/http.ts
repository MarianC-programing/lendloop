import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { hmacHex, timingSafeEqual } from "./lib/hmac";

const http = httpRouter();
const MAX_SKEW_MS = 5 * 60 * 1000;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Verifies requests coming from n8n.
 * Signature = HMAC-SHA256(secret, "<timestamp>.<METHOD>.<path>.<body>").
 * The timestamp window blocks replays; the method+path binding stops a valid
 * signature for one endpoint from being reused on another.
 */
async function verify(request: Request, body: string): Promise<Response | null> {
  const secret = process.env.N8N_TO_LENDLOOP_SECRET;
  if (!secret) return json({ error: "integration not configured" }, 503);

  const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
  const received = request.headers.get("x-lendloop-signature") ?? "";
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) {
    return json({ error: "stale or invalid timestamp" }, 401);
  }
  const { pathname } = new URL(request.url);
  const expected = `sha256=${await hmacHex(secret, `${timestamp}.${request.method}.${pathname}.${body}`)}`;
  if (!timingSafeEqual(expected, received)) return json({ error: "invalid signature" }, 401);
  return null;
}

function parseJson(body: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

http.route({
  path: "/api/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const denied = await verify(request, "");
    if (denied) return denied;
    return json(await ctx.runQuery(internal.automation.listOverdue, {}));
  }),
});

http.route({
  path: "/api/reminder-result",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    const denied = await verify(request, raw);
    if (denied) return denied;

    const b = parseJson(raw);
    if (
      !b ||
      typeof b.loanId !== "string" ||
      typeof b.date !== "string" ||
      (b.outcome !== "sent" && b.outcome !== "failed") ||
      (b.detail !== undefined && typeof b.detail !== "string")
    ) {
      return json({ error: "invalid body" }, 400);
    }
    const result = await ctx.runMutation(internal.automation.recordReminderResult, {
      loanId: b.loanId,
      date: b.date,
      outcome: b.outcome,
      detail: b.detail,
    });
    return json(result, result.ok ? 200 : 400);
  }),
});

/** Called by the n8n error workflow so failed runs are visible in the app's log. */
http.route({
  path: "/api/automation-failure",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    const denied = await verify(request, raw);
    if (denied) return denied;

    const b = parseJson(raw);
    if (!b || typeof b.workflow !== "string" || typeof b.executionId !== "string") {
      return json({ error: "invalid body" }, 400);
    }
    const message = typeof b.message === "string" ? b.message : "no message";
    await ctx.runMutation(internal.automation.recordEvent, {
      kind: "failure",
      outcome: "failed",
      idempotencyKey: `failure:${b.workflow.slice(0, 60)}:${b.executionId.slice(0, 60)}`,
      detail: `${b.workflow}: ${message}`,
    });
    return json({ ok: true });
  }),
});

export default http;
