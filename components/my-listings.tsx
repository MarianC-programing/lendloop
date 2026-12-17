"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, LIMITS } from "../convex/lib/constants";
import { useRunner } from "@/lib/use-runner";
import { Badge, Button, Card, Empty, ErrorText, inputClass } from "./ui";

type Values = { name: string; category: string; condition: string; description: string };
const blank: Values = { name: "", category: CATEGORIES[0], condition: "good", description: "" };

export function MyListings() {
  const tools = useQuery(api.tools.listMine);
  const create = useMutation(api.tools.create);
  const { run, error, busy } = useRunner();
  const [formKey, setFormKey] = useState(0);

  return (
    <section className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <Card>
        <h2 className="mb-3 font-semibold">List a tool</h2>
        <ToolForm
          key={formKey}
          initial={blank}
          submitLabel="List tool"
          busy={busy}
          onSubmit={async (values) => {
            const ok = await run(() => create(values));
            if (ok) setFormKey((k) => k + 1); // reset the form
          }}
        />
        <ErrorText>{error}</ErrorText>
      </Card>

      <div>
        <h2 className="mb-3 font-semibold">My listings</h2>
        {tools === undefined ? (
          <p className="text-sm text-stone-500">Loading…</p>
        ) : tools.length === 0 ? (
          <Empty>You haven’t listed anything yet.</Empty>
        ) : (
          <ul className="grid gap-3">
            {tools.map((t) => (
              <li key={t._id}>
                <ListingRow tool={t} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ListingRow({ tool }: { tool: Doc<"tools"> }) {
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const { run, error, busy } = useRunner();
  const [editing, setEditing] = useState(false);

  return (
    <Card>
      {editing ? (
        <ToolForm
          initial={tool}
          submitLabel="Save changes"
          busy={busy}
          onSubmit={async (values) => {
            const ok = await run(() => update({ toolId: tool._id, ...values }));
            if (ok !== undefined) setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold">{tool.name}</h3>
            <Badge tone={tool.available ? "green" : "amber"}>{tool.available ? "Available" : "On loan"}</Badge>
          </div>
          <p className="mt-1 flex gap-2">
            <Badge>{tool.category}</Badge>
            <Badge>{tool.condition}</Badge>
          </p>
          {tool.description && <p className="mt-2 text-sm text-stone-600">{tool.description}</p>}
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Delete “${tool.name}”? Pending requests will be declined.`)) {
                  void run(() => remove({ toolId: tool._id }));
                }
              }}
            >
              Delete
            </Button>
          </div>
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

function ToolForm({
  initial,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: Values;
  submitLabel: string;
  busy: boolean;
  onSubmit: (v: Values) => void | Promise<void>;
  onCancel?: () => void;
}) {
  const [v, setV] = useState<Values>({
    name: initial.name,
    category: initial.category,
    condition: initial.condition,
    description: initial.description,
  });
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(v);
      }}
      className="grid gap-3"
    >
      <label className="text-sm font-medium">
        Name
        <input required minLength={2} maxLength={LIMITS.name} value={v.name} onChange={set("name")} className={inputClass} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-medium">
          Category
          <select value={v.category} onChange={set("category")} className={inputClass}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Condition
          <select value={v.condition} onChange={set("condition")} className={inputClass}>
            {CONDITIONS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="text-sm font-medium">
        Short description
        <textarea rows={3} maxLength={LIMITS.description} value={v.description} onChange={set("description")} className={inputClass} />
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
