import { NextRequest, NextResponse } from "next/server";
import { sbAdmin, sbServer } from "@/lib/server/supabase";
import { allow } from "@/lib/server/ratelimit";
import { sendEmail, welcomeEmail } from "@/lib/server/email";
import { track } from "@/lib/server/usage";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { email: e, code: c } = await req.json().catch(() => ({}));
  const email = String(e ?? "").trim().toLowerCase(), code = String(c ?? "").replace(/\D/g, "");
  if (!email || code.length !== 6) return NextResponse.json({ error: "Enter the 6-digit code from your email." }, { status: 400 });
  if (!allow(`verify:${email}`, 8, 10 * 60_000)) return NextResponse.json({ error: "Too many wrong codes. Request a new one in a few minutes." }, { status: 429 });

  const sb = await sbServer(); // sets the session cookies on success
  const { data, error } = await sb.auth.verifyOtp({ email, token: code, type: "email" });
  if (error || !data.user) return NextResponse.json({ error: "That code is incorrect or has expired." }, { status: 400 });

  const db = sbAdmin();
  const { data: prof } = await db.from("profiles").select("welcomed").eq("id", data.user.id).maybeSingle();
  if (prof && !prof.welcomed) { await db.from("profiles").update({ welcomed: true }).eq("id", data.user.id); void sendEmail({ to: email, ...welcomeEmail() }); }
  track("api_requests"); track("sign_ins");
  return NextResponse.json({ ok: true });
}
