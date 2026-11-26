import { NextResponse } from "next/server";
import { getAuth } from "@/lib/server/auth";
import { liveStats, maybePeak } from "@/lib/server/presence";

export const dynamic = "force-dynamic";

export async function GET() {
  const a = await getAuth();
  if (!a?.isAdmin) return NextResponse.json({ error: "Not found" }, { status: 404 });
  void maybePeak();
  return NextResponse.json({ ...(await liveStats()), t: Date.now() });
}
