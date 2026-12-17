import { ConvexError } from "convex/values";

/** User-facing message from a failed Convex call. */
export function errMsg(e: unknown): string {
  if (e instanceof ConvexError) {
    return typeof e.data === "string" ? e.data : "Something went wrong";
  }
  return "Something went wrong. Please try again.";
}

export function timeAgo(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "1 day ago" : `${d} days ago`;
}

type Activity = { kind: string; outcome: string; at: number };

export function activityText(a: Activity): string {
  const what =
    a.kind === "overdue_reminder" ? "Reminder" : a.kind === "failure" ? "Automation error" : "Notification";
  return `${what} ${a.outcome} ${timeAgo(a.at)}`;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}
