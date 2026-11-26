import { demoMode } from "./config";
import { sbAdmin } from "./supabase";
import { FREE_TESTS_PER_DAY } from "../plan";

const mem: Map<string, number> = ((globalThis as any).__free ??= new Map());
const today = () => new Date().toISOString().slice(0, 10);

export async function freeTestsLeft(id: string): Promise<number> {
  if (demoMode()) return Math.max(0, FREE_TESTS_PER_DAY - (mem.get(`${id}:${today()}`) ?? 0));
  const { data } = await sbAdmin().from("free_usage").select("tests").eq("user_id", id).eq("day", today()).maybeSingle();
  return Math.max(0, FREE_TESTS_PER_DAY - (data?.tests ?? 0));
}
/** Uses one free test. Returns false when today's allowance is already used. */
export async function bumpFreeTest(id: string): Promise<boolean> {
  if (demoMode()) {
    const k = `${id}:${today()}`, n = mem.get(k) ?? 0;
    if (n >= FREE_TESTS_PER_DAY) return false;
    mem.set(k, n + 1); return true;
  }
  const { data, error } = await sbAdmin().rpc("bump_free_test", { p_user: id, p_limit: FREE_TESTS_PER_DAY });
  if (error) throw error;
  return (data as number) >= 0;
}
