"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import { AdminPanel } from "./admin-panel";
import { BrowseTools } from "./browse-tools";
import { LoanList } from "./loan-list";
import { MyListings } from "./my-listings";
import { Badge, ErrorText } from "./ui";
import { errMsg } from "@/lib/format";

type Tab = "browse" | "listings" | "requests" | "incoming" | "admin";

export function Dashboard() {
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me);
  const [tab, setTab] = useState<Tab>("browse");
  const [setupError, setSetupError] = useState<string | null>(null);

  // Create the profile on first sign-in. The server decides the role.
  useEffect(() => {
    store({}).catch((e) => setSetupError(errMsg(e)));
  }, [store]);

  if (setupError) return <ErrorText>{setupError}</ErrorText>;
  if (!me) return <p className="py-20 text-center text-sm text-stone-500">Setting up your profile…</p>;

  const tabs: { id: Tab; label: string }[] = [
    { id: "browse", label: "Browse tools" },
    { id: "listings", label: "My listings" },
    { id: "requests", label: "My requests" },
    { id: "incoming", label: "Incoming requests" },
    ...(me.role === "admin" ? [{ id: "admin" as Tab, label: "Admin" }] : []),
  ];

  return (
    <main>
      <p className="mb-4 flex items-center gap-2 text-sm text-stone-600">
        Signed in as <strong>{me.name}</strong>
        {me.role === "admin" && <Badge tone="blue">admin</Badge>}
        {me.trustedLender && <Badge tone="green">Trusted Lender</Badge>}
      </p>

      <nav aria-label="Sections" className="mb-6 flex gap-1 overflow-x-auto border-b border-stone-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? "page" : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t.id
                ? "border-emerald-700 text-emerald-800"
                : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "browse" && <BrowseTools isAdmin={me.role === "admin"} />}
      {tab === "listings" && <MyListings />}
      {tab === "requests" && <RequestsView />}
      {tab === "incoming" && <IncomingView />}
      {tab === "admin" && me.role === "admin" && <AdminPanel />}
    </main>
  );
}

function RequestsView() {
  const loans = useQuery(api.loans.listMyRequests);
  return <LoanList loans={loans} mode="borrower" emptyText="You haven’t requested any tools yet." />;
}

function IncomingView() {
  const loans = useQuery(api.loans.listIncoming);
  return <LoanList loans={loans} mode="lender" emptyText="Nobody has asked to borrow your tools yet." />;
}
