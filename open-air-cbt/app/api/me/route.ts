import { NextResponse } from "next/server";
import { getAuth } from "@/lib/server/auth";
import { freeTestsLeft } from "@/lib/server/free";
import { track } from "@/lib/server/usage";
import { FREE_MAX_QUESTIONS, PRICE_NGN, type Me } from "@/lib/plan";

export const dynamic = "force-dynamic";

export async function GET() {
  const a = await getAuth();
  if (!a) return NextResponse.json({ code: "auth", error: "Please sign in." }, { status: 401 });
  track("api_requests");
  const me: Me = {
    id: a.id, email: a.email, isPro: a.isPro, expiresAt: a.expiresAt, isAdmin: a.isAdmin, price: PRICE_NGN, freeMaxQuestions: FREE_MAX_QUESTIONS,
    freeTestsLeft: a.isPro ? null : await freeTestsLeft(a.id),
  };
  return NextResponse.json(me);
}
