import { demoMode, supabaseConfigured } from "./config";
import { sbAdmin } from "./supabase";

// Counters are batched in memory and flushed to Supabase every 30 s (one small RPC per key).
const g = globalThis as any;
const st: { buf: Map<string, number>; demo: Map<string, number>; max: Map<string, number>; timer: any } =
  (g.__usage ??= { buf: new Map(), demo: new Map(), max: new Map(), timer: null });

export function track(key: string, by = 1) {
  if (!by) return;
  if (!supabaseConfigured()) { st.demo.set(key, (st.demo.get(key) ?? 0) + by); return; }
  st.buf.set(key, (st.buf.get(key) ?? 0) + by);
  if (!st.timer) { st.timer = setInterval(() => void flush(), 30_000); st.timer.unref?.(); process.once("SIGTERM", () => void flush()); }
}
export async function flush() {
  if (!st.buf.size || !supabaseConfigured()) return;
  const entries = [...st.buf]; st.buf.clear();
  await Promise.all(entries.map(async ([k, v]) => {
    const { error } = await sbAdmin().rpc("incr_usage", { p_key: k, p_by: v });
    if (error) st.buf.set(k, (st.buf.get(k) ?? 0) + v); // keep for next flush
  }));
}
export async function recordMax(key: string, val: number) {
  if (!supabaseConfigured()) { st.max.set(key, Math.max(st.max.get(key) ?? 0, val)); return; }
  await sbAdmin().rpc("max_usage", { p_key: key, p_val: val });
}
export const demoCounters = () => ({ sums: st.demo, max: st.max });
export { demoMode };
