import { NextRequest, NextResponse } from "next/server";
import { fetchExplanation, hasKey } from "@/lib/aloc";
import { mockExplain } from "@/lib/mock";
import { getAuth } from "@/lib/server/auth";
import { track } from "@/lib/server/usage";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const a = await getAuth();
  if (!a) return NextResponse.json({ code: "auth", error: "Please sign in." }, { status: 401 });
  // Explanations cost ALOC credits, so they are a Pro feature.
  if (!a.isPro) return NextResponse.json({ code: "pro_required", error: "Answer explanations are a Pro feature." }, { status: 402 });

  const { id } = await params;
  track("api_requests");
  if (id.startsWith("mock-") || !hasKey()) {
    const m = mockExplain(id);
    return m ? NextResponse.json(m) : NextResponse.json({ error: "No explanation available in demo mode" }, { status: 404 });
  }
  try {
    track("aloc_explain_calls"); // one L3 credit; the client caches the answer
    return NextResponse.json(await fetchExplanation(id));
  } catch (e) {
    console.error("[aloc] explain failed:", e);
    return NextResponse.json({ error: "Could not load explanation" }, { status: 502 });
  }
}
