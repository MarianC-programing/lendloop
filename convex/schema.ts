import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Perfil mínimo. La fuente de verdad del ROL es esta tabla (no el cliente).
  users: defineTable({
    tokenIdentifier: v.string(), // identidad verificada de Clerk
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
    available: v.boolean(), // false mientras hay un préstamo aprobado activo
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD
    endDate: v.string(), // YYYY-MM-DD
    status: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
    ),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_status_end", ["status", "endDate"]),

  // Registro de automatizaciones; idempotencyKey único evita duplicados en reintentos.
  automationEvents: defineTable({
    loanId: v.optional(v.id("loans")), // absent for workflow-level failures
    kind: v.union(
      v.literal("status_notification"),
      v.literal("overdue_reminder"),
      v.literal("failure"),
    ),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    idempotencyKey: v.string(),
    detail: v.optional(v.string()),
    at: v.number(), // last time this event changed (ms)
  })
    .index("by_loan", ["loanId"])
    .index("by_key", ["idempotencyKey"]),
});
