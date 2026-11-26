import { NextRequest, NextResponse } from "next/server";
import { fetchQuestions, hasKey } from "@/lib/aloc";
import { mockQuestions } from "@/lib/mock";
import { getAuth } from "@/lib/server/auth";
import { bumpFreeTest } from "@/lib/server/free";
import { track } from "@/lib/server/usage";
import { FREE_MAX_QUESTIONS, FREE_TESTS_PER_DAY } from "@/lib/plan";

export const dynamic = "force-dynamic";
const deny = (status: number, code: string, error: string) => NextResponse.json({ code, error }, { status });

export async function GET(req: NextRequest) {
  const a = await getAuth();
  if (!a) return deny(401, "auth", "Please sign in.");

  const p = req.nextUrl.searchParams;
  const examType = p.get("examType") === "waec" ? "waec" : "utme";
  const subject = (p.get("subject") ?? "english").toLowerCase();
  const year = p.get("year") || undefined;
  const topic = p.get("topic") || undefined;
  let limit = Math.min(Math.max(Number(p.get("limit")) || 40, 1), 100);

  if (!a.isPro) {
    if (p.get("mode") === "jamb") return deny(402, "pro_required", "The 4-subject JAMB mock is a Pro feature.");
    limit = Math.min(limit, FREE_MAX_QUESTIONS);
    if (!(await bumpFreeTest(a.id))) return deny(402, "free_limit", `The free plan includes ${FREE_TESTS_PER_DAY} practice tests a day. Upgrade for unlimited practice.`);
  }

  let source: "aloc" | "mock" = "mock";
  let questions = null as ReturnType<typeof mockQuestions> | null;
  if (hasKey()) {
    try {
      track("aloc_question_calls");
      const q = await fetchQuestions({ examType, subject, year, topic, limit });
      if (q.length) { questions = q; source = "aloc"; }
    } catch (e) { console.error("[aloc] questions failed, using mock data:", e); }
  }
  questions ??= mockQuestions({ subject, topic, year, limit });

  const body = JSON.stringify({ source, questions });
  track("api_requests"); track("questions_served", questions.length); track("bytes_out", body.length);
  return new NextResponse(body, { headers: { "Content-Type": "application/json" } });
}
