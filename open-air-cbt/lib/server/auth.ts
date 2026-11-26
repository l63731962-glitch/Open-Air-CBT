import { cookies } from "next/headers";
import { ADMIN_EMAIL, demoMode, isAdminEmail, supabaseConfigured } from "./config";
import { sbAdmin, sbServer } from "./supabase";

export interface Auth { id: string; email: string; isPro: boolean; expiresAt: string | null; isAdmin: boolean }

// Verified session check (calls Supabase Auth, not just the cookie). Returns null when signed out.
export async function getAuth(): Promise<Auth | null> {
  if (demoMode()) {
    const store = await cookies();
    const uid = store.get("demo_uid")?.value ?? "demo-admin";
    const email = uid === "demo-admin" ? ADMIN_EMAIL : `${uid}@demo.test`;
    return { id: uid, email, isPro: store.get("demo_free")?.value !== "1" || isAdminEmail(email), expiresAt: null, isAdmin: isAdminEmail(email) };
  }
  if (!supabaseConfigured()) return null;
  const { data } = await (await sbServer()).auth.getUser();
  const user = data.user;
  if (!user?.email) return null;
  const db = sbAdmin();
  let { data: prof } = await db.from("profiles").select("plan_expires_at").eq("id", user.id).maybeSingle();
  if (!prof) { await db.from("profiles").upsert({ id: user.id, email: user.email.toLowerCase() }); prof = { plan_expires_at: null }; }
  const exp: string | null = prof.plan_expires_at ?? null;
  const admin = isAdminEmail(user.email);
  return { id: user.id, email: user.email.toLowerCase(), isPro: admin || (!!exp && new Date(exp).getTime() > Date.now()), expiresAt: exp, isAdmin: admin };
}

// Cheaper check for hot paths (heartbeats): verifies the session but skips the profile lookup.
export async function getUserLite(): Promise<{ id: string; email: string; isAdmin: boolean } | null> {
  if (demoMode()) { const a = await getAuth(); return a && { id: a.id, email: a.email, isAdmin: a.isAdmin }; }
  if (!supabaseConfigured()) return null;
  const { data } = await (await sbServer()).auth.getUser();
  return data.user?.email ? { id: data.user.id, email: data.user.email.toLowerCase(), isAdmin: isAdminEmail(data.user.email) } : null;
}
