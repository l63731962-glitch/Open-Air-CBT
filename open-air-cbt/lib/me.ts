import { del, get, set } from "./db";
import type { Me } from "./plan";

// Local data belongs to one student. If a different student signs in on the same device
// (cyber cafe, shared phone), wipe the previous student's local history first.
export async function bindOwner(id: string) {
  const owner = await get<string>("owner");
  if (owner && owner !== id) await Promise.all([del("results"), del("session"), del("me")]);
  if (owner !== id) await set("owner", id);
}

// Current student + plan. Offline, falls back to the last known plan so exams keep working.
export async function loadMe(): Promise<Me | null> {
  try {
    const r = await fetch("/api/me", { cache: "no-store" });
    if (r.status === 401) { await del("me"); return null; }
    if (!r.ok) throw new Error("me failed");
    const me = (await r.json()) as Me;
    await bindOwner(me.id);
    await set("me", me);
    return me;
  } catch { return (await get<Me>("me")) ?? null; }
}
