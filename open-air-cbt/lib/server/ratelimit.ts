// Small in-memory limiter (fine for a single Render instance). Returns true when the call is allowed.
const hits = ((globalThis as any).__rl ??= new Map<string, number[]>()) as Map<string, number[]>;
export function allow(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return false; }
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return true;
}
