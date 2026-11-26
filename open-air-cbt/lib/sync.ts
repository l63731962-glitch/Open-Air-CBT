import { get, set } from "./db";
import { loadMe } from "./me";
import type { ExamResult } from "./types";

// Pushes results finished offline to /api/results once the network is back.
export async function syncPending() {
  if (typeof navigator === "undefined" || !navigator.onLine) return;
  if (!(await loadMe())) return; // not signed in (or a different student: local data was reset)
  const all = await get<ExamResult[]>("results");
  const pending = all?.filter((r) => !r.synced) ?? [];
  if (!all || !pending.length) return;
  try {
    const body = pending.map(({ id, mode, examType, finishedAt, durationUsed, subjects, total, max, percent, topics }) => ({
      id, mode, examType, finishedAt, durationUsed, subjects, total, max, percent, topics,
    }));
    const res = await fetch("/api/results", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return;
    const ids = new Set(pending.map((p) => p.id));
    const latest = (await get<ExamResult[]>("results")) ?? all;
    await set("results", latest.map((r) => (ids.has(r.id) ? { ...r, synced: true } : r)));
  } catch { /* retry on next reconnect */ }
}
