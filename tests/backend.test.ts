/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { hmacHex } from "../convex/lib/hmac";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

const ISSUER = "https://test.clerk.accounts.dev";
const alice = { subject: "alice", issuer: ISSUER, name: "Alice", email: "alice@example.com", emailVerified: true };
const bob = { subject: "bob", issuer: ISSUER, name: "Bob", email: "bob@example.com", emailVerified: true };
const carol = { subject: "carol", issuer: ISSUER, name: "Carol", email: "carol@example.com", emailVerified: true };
const root = { subject: "root", issuer: ISSUER, name: "Root", email: "root@example.com", emailVerified: true };

const SECRET = "test-n8n-secret";
const nextWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
const inTenDays = () => new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

function setup() {
  const t = convexTest(schema, modules);
  return {
    t,
    asAlice: t.withIdentity(alice),
    asBob: t.withIdentity(bob),
    asCarol: t.withIdentity(carol),
    asRoot: t.withIdentity(root),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  process.env.ADMIN_EMAILS = "root@example.com";
  process.env.N8N_TO_LENDLOOP_SECRET = SECRET;
});
afterEach(() => {
  vi.useRealTimers();
});

const newTool = { name: "Cordless drill", category: "power tools", condition: "good", description: "18V" };

describe("roles", () => {
  it("makes only verified, allow-listed emails admin; everyone else is a user", async () => {
    const { asAlice, asRoot } = setup();
    await asAlice.mutation(api.users.store, {});
    await asRoot.mutation(api.users.store, {});
    expect((await asAlice.query(api.users.me, {}))?.role).toBe("user");
    expect((await asRoot.query(api.users.me, {}))?.role).toBe("admin");
  });

  it("does not promote an allow-listed email that is not verified", async () => {
    const { t } = setup();
    const unverified = t.withIdentity({ ...root, emailVerified: false });
    await unverified.mutation(api.users.store, {});
    expect((await unverified.query(api.users.me, {}))?.role).toBe("user");
  });

  it("only admins can mark a Trusted Lender", async () => {
    const { asAlice, asBob, asRoot } = setup();
    const aliceId = await asAlice.mutation(api.users.store, {});
    await asBob.mutation(api.users.store, {});
    await asRoot.mutation(api.users.store, {});
    await expect(asBob.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true })).rejects.toThrow(/admin/i);
    await asRoot.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true });
    expect((await asAlice.query(api.users.me, {}))?.trustedLender).toBe(true);
  });
});

describe("tools", () => {
  it("public list exposes only name and category of available tools", async () => {
    const { t, asAlice } = setup();
    await asAlice.mutation(api.users.store, {});
    await asAlice.mutation(api.tools.create, newTool);
    const pub = await t.query(api.tools.listPublic, {});
    expect(pub).toEqual([{ name: "Cordless drill", category: "power tools" }]);
  });

  it("rejects anonymous writes and invalid input", async () => {
    const { t, asAlice } = setup();
    await expect(t.mutation(api.tools.create, newTool)).rejects.toThrow(/unauthenticated/i);
    await asAlice.mutation(api.users.store, {});
    await expect(asAlice.mutation(api.tools.create, { ...newTool, category: "weapons" })).rejects.toThrow(/category/i);
  });

  it("users edit/delete only their own listings; admin can remove but not edit", async () => {
    const { asAlice, asBob, asRoot } = setup();
    await asAlice.mutation(api.users.store, {});
    await asBob.mutation(api.users.store, {});
    await asRoot.mutation(api.users.store, {});
    const toolId = await asAlice.mutation(api.tools.create, newTool);

    await expect(asBob.mutation(api.tools.update, { toolId, ...newTool, name: "Hacked" })).rejects.toThrow(/forbidden/i);
    await expect(asBob.mutation(api.tools.remove, { toolId })).rejects.toThrow(/forbidden/i);
    await expect(asRoot.mutation(api.tools.update, { toolId, ...newTool, name: "Admin edit" })).rejects.toThrow(/forbidden/i);
    await asRoot.mutation(api.tools.remove, { toolId });
    expect(await asAlice.query(api.tools.listMine, {})).toHaveLength(0);
  });
});

describe("loans", () => {
  async function scenario() {
    const s = setup();
    await s.asAlice.mutation(api.users.store, {});
    await s.asBob.mutation(api.users.store, {});
    await s.asCarol.mutation(api.users.store, {});
    await s.asRoot.mutation(api.users.store, {});
    const toolId = await s.asAlice.mutation(api.tools.create, newTool);
    return { ...s, toolId };
  }

  it("enforces the whole lifecycle with server-side ownership checks", async () => {
    const { asAlice, asBob, asCarol, toolId } = await scenario();

    await expect(asAlice.mutation(api.loans.request, { toolId, startDate: nextWeek(), endDate: inTenDays() })).rejects.toThrow(/own tool/i);
    const loanId = await asBob.mutation(api.loans.request, { toolId, startDate: nextWeek(), endDate: inTenDays() });

    // A third party cannot decide, and the borrower cannot approve their own request.
    await expect(asCarol.mutation(api.loans.decide, { loanId, decision: "approved" })).rejects.toThrow(/forbidden/i);
    await expect(asBob.mutation(api.loans.decide, { loanId, decision: "approved" })).rejects.toThrow(/forbidden/i);

    await asAlice.mutation(api.loans.decide, { loanId, decision: "approved" });
    await expect(asAlice.mutation(api.loans.decide, { loanId, decision: "approved" })).rejects.toThrow(/already/i);

    // Tool is now unavailable and cannot be requested again.
    await expect(asCarol.mutation(api.loans.request, { toolId, startDate: nextWeek(), endDate: inTenDays() })).rejects.toThrow(/not available/i);

    await expect(asBob.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/forbidden/i);
    await asAlice.mutation(api.loans.markReturned, { loanId });
    expect((await asAlice.query(api.tools.listMine, {}))[0].available).toBe(true);
  });

  it("validates dates on the server", async () => {
    const { asBob, toolId } = await scenario();
    await expect(asBob.mutation(api.loans.request, { toolId, startDate: "2020-01-01", endDate: "2020-01-02" })).rejects.toThrow(/past/i);
    await expect(asBob.mutation(api.loans.request, { toolId, startDate: inTenDays(), endDate: nextWeek() })).rejects.toThrow(/end date/i);
    await expect(asBob.mutation(api.loans.request, { toolId, startDate: "not-a-date", endDate: "x" })).rejects.toThrow(/invalid/i);
  });

  it("scopes loan lists: borrower, lender and admin see the right sets", async () => {
    const { asAlice, asBob, asCarol, asRoot, toolId } = await scenario();
    await asBob.mutation(api.loans.request, { toolId, startDate: nextWeek(), endDate: inTenDays() });
    expect(await asBob.query(api.loans.listMyRequests, {})).toHaveLength(1);
    expect(await asAlice.query(api.loans.listIncoming, {})).toHaveLength(1);
    expect(await asCarol.query(api.loans.listMyRequests, {})).toHaveLength(0);
    expect(await asCarol.query(api.loans.listAll, {})).toHaveLength(0); // non-admin: nothing
    expect(await asRoot.query(api.loans.listAll, {})).toHaveLength(1);
  });
});

describe("n8n -> Convex HTTP endpoints", () => {
  async function signed(method: string, path: string, body: string, ts = Date.now()) {
    const sig = await hmacHex(SECRET, `${ts}.${method}.${path}.${body}`);
    return { "x-lendloop-timestamp": String(ts), "x-lendloop-signature": `sha256=${sig}`, "content-type": "application/json" };
  }

  it("rejects missing/invalid signatures and stale timestamps", async () => {
    const { t } = setup();
    expect((await t.fetch("/api/overdue-loans", { method: "GET" })).status).toBe(401);
    const bad = await signed("GET", "/api/overdue-loans", "");
    bad["x-lendloop-signature"] = "sha256=deadbeef";
    expect((await t.fetch("/api/overdue-loans", { method: "GET", headers: bad })).status).toBe(401);
    const stale = await signed("GET", "/api/overdue-loans", "", Date.now() - 10 * 60_000);
    expect((await t.fetch("/api/overdue-loans", { method: "GET", headers: stale })).status).toBe(401);
  });

  it("a signature for one endpoint cannot be replayed on another", async () => {
    const { t } = setup();
    const body = JSON.stringify({ workflow: "w", executionId: "1" });
    const headers = await signed("POST", "/api/automation-failure", body);
    const res = await t.fetch("/api/reminder-result", { method: "POST", headers, body });
    expect(res.status).toBe(401);
  });

  it("accepts a valid signed request and makes the write-back idempotent", async () => {
    const { t, asAlice, asBob } = setup();
    await asAlice.mutation(api.users.store, {});
    await asBob.mutation(api.users.store, {});
    const toolId = await asAlice.mutation(api.tools.create, newTool);
    const loanId = await asBob.mutation(api.loans.request, { toolId, startDate: nextWeek(), endDate: inTenDays() });

    const ok = await t.fetch("/api/overdue-loans", { method: "GET", headers: await signed("GET", "/api/overdue-loans", "") });
    expect(ok.status).toBe(200);
    expect((await ok.json()).loans).toEqual([]);

    const body = JSON.stringify({ loanId, date: "2026-12-15", outcome: "sent" });
    const send = async () =>
      t.fetch("/api/reminder-result", { method: "POST", headers: await signed("POST", "/api/reminder-result", body), body });
    const first = await (await send()).json();
    const second = await (await send()).json();
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);

    const rows = await t.run(async (ctx) => ctx.db.query("automationEvents").collect());
    expect(rows.filter((r) => r.kind === "overdue_reminder")).toHaveLength(1);
  });
});
