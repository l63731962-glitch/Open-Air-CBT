import { NextResponse } from "next/server";
import { getAuth } from "@/lib/server/auth";
import { serverConfig } from "@/lib/server/config";
import { collect, recentPayments } from "@/lib/server/stats";
import { evaluate, PRICING_AS_OF } from "@/lib/pricing";

export const dynamic = "force-dynamic";

// Owner only. Anyone else gets a plain 404 so the endpoint looks like it does not exist.
export async function GET() {
  const a = await getAuth();
  if (!a?.isAdmin) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [{ usage, extra }, payments] = await Promise.all([collect(), recentPayments()]);
  const config = serverConfig();
  return NextResponse.json({ usage, extra, config, evaluation: evaluate(usage, config), payments, pricingAsOf: PRICING_AS_OF, generatedAt: Date.now() });
}
