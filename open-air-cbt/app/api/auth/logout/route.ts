import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/server/config";
import { sbServer } from "@/lib/server/supabase";

export async function POST() {
  if (supabaseConfigured()) await (await sbServer()).auth.signOut();
  return NextResponse.json({ ok: true });
}
