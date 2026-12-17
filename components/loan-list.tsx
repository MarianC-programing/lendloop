"use client";

import { useMutation } from "convex/react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { activityText } from "@/lib/format";
import { useRunner } from "@/lib/use-runner";
import { Badge, Button, Card, Empty, ErrorText } from "./ui";

export type LoanRow = {
  _id: Id<"loans">;
  toolName: string;
  startDate: string;
  endDate: string;
  status: "requested" | "approved" | "declined" | "returned";
  overdue: boolean;
  lenderName: string;
  borrowerName: string;
  activity: { kind: string; outcome: string; at: number }[];
};

const statusTone = { requested: "amber", approved: "green", declined: "red", returned: "neutral" } as const;

export function LoanList({
  loans,
  mode,
  emptyText,
}: {
  loans: LoanRow[] | undefined;
  mode: "borrower" | "lender" | "admin";
  emptyText: string;
}) {
  if (loans === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (loans.length === 0) return <Empty>{emptyText}</Empty>;
  return (
    <ul className="grid gap-3">
      {loans.map((l) => (
        <li key={l._id}>
          <LoanCard loan={l} mode={mode} />
        </li>
      ))}
    </ul>
  );
}

function LoanCard({ loan, mode }: { loan: LoanRow; mode: "borrower" | "lender" | "admin" }) {
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, error, busy } = useRunner();

  const who =
    mode === "borrower"
      ? `Lender: ${loan.lenderName}`
      : mode === "lender"
        ? `Borrower: ${loan.borrowerName}`
        : `${loan.borrowerName} borrowing from ${loan.lenderName}`;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{loan.toolName}</h3>
          <p className="text-sm text-stone-600">{who}</p>
          <p className="text-sm text-stone-600">
            {loan.startDate} → {loan.endDate}
          </p>
        </div>
        <div className="flex gap-2">
          {loan.overdue && <Badge tone="red">Overdue</Badge>}
          <Badge tone={statusTone[loan.status]}>{loan.status}</Badge>
        </div>
      </div>

      {mode === "lender" && loan.status === "requested" && (
        <div className="mt-3 flex gap-2">
          <Button disabled={busy} onClick={() => void run(() => decide({ loanId: loan._id, decision: "approved" }))}>
            Approve
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void run(() => decide({ loanId: loan._id, decision: "declined" }))}>
            Decline
          </Button>
        </div>
      )}
      {mode === "lender" && loan.status === "approved" && (
        <div className="mt-3">
          <Button disabled={busy} onClick={() => void run(() => markReturned({ loanId: loan._id }))}>
            Mark as returned
          </Button>
        </div>
      )}

      {loan.activity.length > 0 && (
        <ul className="mt-3 space-y-0.5 border-t border-stone-100 pt-2 text-xs text-stone-500">
          {loan.activity.map((a, i) => (
            <li key={i} className={a.outcome === "failed" ? "text-red-700" : ""}>
              {activityText(a)}
            </li>
          ))}
        </ul>
      )}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
