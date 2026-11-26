import { NextResponse } from "next/server";
import { getAuth } from "@/lib/server/auth";
import { initialize, paystackConfigured } from "@/lib/server/paystack";
import { allow } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";

export async function POST() {
  const a = await getAuth();
  if (!a) return NextResponse.json({ code: "auth", error: "Please sign in." }, { status: 401 });
  if (!paystackConfigured()) return NextResponse.json({ error: "Payments are not switched on yet." }, { status: 503 });
  if (!allow(`pay:${a.id}`, 10, 10 * 60_000)) return NextResponse.json({ error: "Too many attempts. Please wait a few minutes." }, { status: 429 });
  try {
    const { url, reference } = await initialize(a.email, a.id);
    return NextResponse.json({ url, reference });
  } catch (e) {
    console.error("[paystack] initialize failed:", e);
    return NextResponse.json({ error: "Could not start the payment. Please try again." }, { status: 502 });
  }
}
