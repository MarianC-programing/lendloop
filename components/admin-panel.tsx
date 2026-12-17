"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { useRunner } from "@/lib/use-runner";
import { LoanList } from "./loan-list";
import { Badge, Button, Card, ErrorText } from "./ui";

export function AdminPanel() {
  const users = useQuery(api.users.listAll);
  const loans = useQuery(api.loans.listAll);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { run, error, busy } = useRunner();

  return (
    <section className="grid gap-8">
      <div>
        <h2 className="mb-3 font-semibold">Lenders</h2>
        <ErrorText>{error}</ErrorText>
        {users === undefined ? (
          <p className="text-sm text-stone-500">Loading…</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {users.map((u) => (
              <li key={u._id}>
                <Card>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {u.name}
                      {u.role === "admin" && <Badge tone="blue">admin</Badge>}
                      {u.trustedLender && <Badge tone="green">Trusted Lender</Badge>}
                    </span>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void run(() => setTrusted({ userId: u._id, trusted: !u.trustedLender }))}
                    >
                      {u.trustedLender ? "Remove trust" : "Mark trusted"}
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h2 className="mb-3 font-semibold">All loans</h2>
        <LoanList loans={loans} mode="admin" emptyText="No loans yet." />
      </div>
    </section>
  );
}
