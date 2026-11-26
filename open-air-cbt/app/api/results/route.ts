import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/server/auth";
import { demoMode } from "@/lib/server/config";
import { sbAdmin } from "@/lib/server/supabase";
import { track } from "@/lib/server/usage";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: unknown, max = 1e9) => (Number.isFinite(Number(v)) ? Math.min(Math.max(Number(v), 0), max) : 0);

// Results finished on this device (possibly offline) are pushed here once the network is back.
export async function POST(req: NextRequest) {
  const a = await getAuth();
  if (!a) return NextResponse.json({ code: "auth" }, { status: 401 });
  const list = await req.json().catch(() => null);
  if (!Array.isArray(list)) return NextResponse.json({ error: "Expected an array of results" }, { status: 400 });
  track("api_requests");
  const rows = list.slice(0, 50).filter((r) => r && UUID.test(String(r.id))).map((r) => ({
    id: String(r.id), user_id: a.id, mode: String(r.mode).slice(0, 12), exam_type: String(r.examType).slice(0, 8),
    finished_at: new Date(num(r.finishedAt, 4e12) || Date.now()).toISOString(), duration_used: Math.round(num(r.durationUsed, 86400)),
    total: Math.round(num(r.total, 1000)), max: Math.round(num(r.max, 1000)), percent: Math.round(num(r.percent, 100) * 10) / 10,
    subjects: Array.isArray(r.subjects) ? r.subjects.slice(0, 8) : [], topics: r.topics && typeof r.topics === "object" ? r.topics : {},
  }));
  if (!demoMode() && rows.length) {
    // ignoreDuplicates: a student can never overwrite someone else's row by reusing an id
    const { error } = await sbAdmin().from("exam_results").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (error) { console.error("[results] save failed", error); return NextResponse.json({ error: "Could not save" }, { status: 500 }); }
  }
  return NextResponse.json({ ok: true, received: rows.length });
}

// Recent history for the dashboard on a new device (summaries only; questions stay on the device that took the test).
export async function GET() {
  const a = await getAuth();
  if (!a) return NextResponse.json({ code: "auth" }, { status: 401 });
  if (demoMode()) return NextResponse.json({ results: [] });
  const { data } = await sbAdmin().from("exam_results").select("id,mode,exam_type,finished_at,percent,total,max").eq("user_id", a.id).order("finished_at", { ascending: false }).limit(30);
  return NextResponse.json({ results: (data ?? []).map((r: any) => ({ id: r.id, mode: r.mode, examType: r.exam_type, finishedAt: new Date(r.finished_at).getTime(), percent: Number(r.percent), total: r.total, max: r.max })) });
}
