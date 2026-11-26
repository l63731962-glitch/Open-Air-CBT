import { NextRequest, NextResponse } from "next/server";
import { sbAdmin } from "@/lib/server/supabase";
import { supabaseConfigured } from "@/lib/server/config";
import { allow } from "@/lib/server/ratelimit";
import { loginCodeEmail, sendEmail } from "@/lib/server/email";
import { track } from "@/lib/server/usage";

export const dynamic = "force-dynamic";
const err = (status: number, error: string) => NextResponse.json({ error }, { status });

// We generate the 6-digit code with Supabase Auth (admin API) and send it ourselves through Resend,
// so sign-in does not depend on Supabase's heavily rate-limited built-in email.
export async function POST(req: NextRequest) {
  const { email: raw } = await req.json().catch(() => ({}));
  const email = String(raw ?? "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err(400, "Enter a valid email address.");
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  if (!allow(`code:${email}`, 3, 10 * 60_000) || !allow(`codeip:${ip}`, 20, 10 * 60_000)) return err(429, "Too many attempts. Please wait a few minutes and try again.");
  if (!supabaseConfigured()) return err(503, "Sign-in is not configured yet.");

  const { data, error } = await sbAdmin().auth.admin.generateLink({ type: "magiclink", email });
  const code = data?.properties?.email_otp;
  if (error || !code) { console.error("[auth] generateLink failed:", error); return err(500, "Could not create a sign-in code. Try again."); }
  const sent = await sendEmail({ to: email, ...loginCodeEmail(code) });
  if (!sent.ok) return err(502, "We couldn't send the email. Check the address and try again.");
  track("api_requests"); track("sign_in_codes");
  return NextResponse.json({ ok: true });
}
