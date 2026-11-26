import { demoMode } from "./config";
import { sbAdmin } from "./supabase";
import { recordMax } from "./usage";

// One row per student, so the same person on a phone and a laptop counts as ONE live user.
// "Live" = a heartbeat in the last 100 s. Students on /admin (state "admin") are not counted.
const WINDOW_MS = 100_000;
const mem: Map<string, { t: number; state: string }> = ((globalThis as any).__presence ??= new Map());
export type PresenceState = "browsing" | "exam" | "admin";

export async function touch(id: string, state: PresenceState) {
  if (demoMode()) mem.set(id, { t: Date.now(), state });
  else await sbAdmin().from("presence").upsert({ user_id: id, last_seen: new Date().toISOString(), state }, { onConflict: "user_id" });
  void maybePeak();
}

export async function liveStats(): Promise<{ live: number; inExam: number }> {
  if (demoMode()) {
    const cut = Date.now() - WINDOW_MS; let live = 0, inExam = 0;
    for (const v of mem.values()) if (v.t > cut && v.state !== "admin") { live++; if (v.state === "exam") inExam++; }
    return { live, inExam };
  }
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const base = () => sbAdmin().from("presence").select("user_id", { count: "exact", head: true }).gt("last_seen", since).neq("state", "admin");
  const [a, b] = await Promise.all([base(), base().eq("state", "exam")]);
  return { live: a.count ?? 0, inExam: b.count ?? 0 };
}

let lastPeak = 0;
export async function maybePeak(force = false) {
  if (!force && Date.now() - lastPeak < 60_000) return;
  lastPeak = Date.now();
  try { const { live } = await liveStats(); await recordMax("peak_live", live); } catch { /* non-critical */ }
}
