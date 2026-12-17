"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { CATEGORIES } from "../convex/lib/constants";
import { todayISO } from "@/lib/format";
import { useRunner } from "@/lib/use-runner";
import { Badge, Button, Card, Empty, ErrorText, inputClass } from "./ui";

export function BrowseTools({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState("");
  const tools = useQuery(api.tools.listAll, category ? { category } : {});

  return (
    <section>
      <div className="mb-4 flex items-center gap-3">
        <label htmlFor="category" className="text-sm font-medium">
          Category
        </label>
        <select
          id="category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className={`${inputClass} max-w-48`}
        >
          <option value="">All</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((t) => (
            <li key={t._id}>
              <ToolCard tool={t} isAdmin={isAdmin} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type ToolRow = {
  _id: Id<"tools">;
  name: string;
  category: string;
  condition: string;
  description: string;
  available: boolean;
  ownerName: string;
  ownerTrusted: boolean;
  isMine: boolean;
};

function ToolCard({ tool, isAdmin }: { tool: ToolRow; isAdmin: boolean }) {
  const request = useMutation(api.loans.request);
  const remove = useMutation(api.tools.remove);
  const { run, error, busy } = useRunner();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(() => request({ toolId: tool._id, startDate: start, endDate: end }));
    if (ok) {
      setSent(true);
      setOpen(false);
    }
  }

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">{tool.name}</h3>
        <Badge tone={tool.available ? "green" : "amber"}>{tool.available ? "Available" : "On loan"}</Badge>
      </div>
      <p className="mt-1 flex flex-wrap gap-2 text-xs">
        <Badge>{tool.category}</Badge>
        <Badge>{tool.condition}</Badge>
      </p>
      {tool.description && <p className="mt-2 text-sm text-stone-600">{tool.description}</p>}
      <p className="mt-2 flex items-center gap-2 text-xs text-stone-500">
        {tool.isMine ? "Your listing" : `Lent by ${tool.ownerName}`}
        {tool.ownerTrusted && <Badge tone="green">Trusted Lender</Badge>}
      </p>

      {sent && <p className="mt-3 text-sm text-emerald-800">Request sent. The owner will be notified.</p>}

      <div className="mt-3 flex gap-2">
        {!tool.isMine && tool.available && !sent && (
          <Button variant="secondary" onClick={() => setOpen((o) => !o)}>
            {open ? "Cancel" : "Request to borrow"}
          </Button>
        )}
        {isAdmin && !tool.isMine && (
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Remove “${tool.name}” from the board?`)) void run(() => remove({ toolId: tool._id }));
            }}
          >
            Remove
          </Button>
        )}
      </div>

      {open && (
        <form onSubmit={submit} className="mt-3 grid grid-cols-2 gap-2">
          <label className="text-xs font-medium">
            From
            <input type="date" required min={todayISO()} value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} />
          </label>
          <label className="text-xs font-medium">
            Until
            <input type="date" required min={start || todayISO()} value={end} onChange={(e) => setEnd(e.target.value)} className={inputClass} />
          </label>
          <Button type="submit" disabled={busy} className="col-span-2">
            {busy ? "Sending…" : "Send request"}
          </Button>
        </form>
      )}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
