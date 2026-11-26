import { NextRequest, NextResponse } from "next/server";
import { getUserLite } from "@/lib/server/auth";
import { demoMode } from "@/lib/server/config";
import { touch, type PresenceState } from "@/lib/server/presence";
import { sbAdmin } from "@/lib/server/supabase";
import { track } from "@/lib/server/usage";

export const dynamic = "force-dynamic";
const lastSeenWrite: Map<string, number> = ((globalThis as any).__lsw ??= new Map());

// Heartbeat sent by the app every ~45 s while a tab is visible.
export async function POST(req: NextRequest) {
  const u = await getUserLite();
  if (!u) return NextResponse.json({ code: "auth" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  let state: PresenceState = body.state === "exam" ? "exam" : body.state === "admin" ? "admin" : "browsing";
  if (state === "admin" && !u.isAdmin) state = "browsing";
  await touch(u.id, state);
  track("api_requests"); track("heartbeats");
  if (body.start) track("page_opens");
  const now = Date.now();
  if (!demoMode() && now - (lastSeenWrite.get(u.id) ?? 0) > 3_600_000) { // monthly-active tracking, at most hourly per student
    lastSeenWrite.set(u.id, now);
    await sbAdmin().from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", u.id);
  }
  return NextResponse.json({ ok: true });
}
