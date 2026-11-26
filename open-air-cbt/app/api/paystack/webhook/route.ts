import { NextRequest, NextResponse } from "next/server";
import { activate, paystackConfigured, validSignature } from "@/lib/server/paystack";

export const dynamic = "force-dynamic";

// Paystack calls this after every successful charge, even if the student closed the tab.
// Add https://YOUR-APP/api/paystack/webhook under Paystack > Settings > API Keys & Webhooks.
export async function POST(req: NextRequest) {
  if (!paystackConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-paystack-signature"))) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  let evt: any;
  try { evt = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  if (evt.event === "charge.success" && evt.data?.reference) {
    try { await activate(String(evt.data.reference)); }
    catch (e) { console.error("[paystack] webhook activate failed:", e); return NextResponse.json({ ok: false }, { status: 500 }); } // Paystack retries
  }
  return NextResponse.json({ ok: true });
}
