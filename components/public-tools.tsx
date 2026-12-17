"use client";

import { useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Badge, Empty } from "./ui";

/** Public, read-only: name and category only. No owner details ever reach this page. */
export function PublicTools() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <section aria-labelledby="available-heading">
      <h2 id="available-heading" className="mb-3 text-lg font-semibold">
        Available in the neighborhood
      </h2>
      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading tools…</p>
      ) : tools.length === 0 ? (
        <Empty>No tools listed yet. Sign in and be the first to lend one.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((t, i) => (
            <li key={i} className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3">
              <span className="font-medium">{t.name}</span>
              <Badge>{t.category}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
